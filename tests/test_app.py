"""Backend tests. Run:  python -m pytest -q   (or: python tests/test_app.py)"""
import os
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import create_app  # noqa: E402


def csrf(client, path="/login"):
    html = client.get(path).get_data(as_text=True)
    return re.search(r'name="csrf" value="([0-9a-f]+)"', html).group(1)


class AppTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        self.tmp.close()
        self.app = create_app({"TESTING": True, "DATABASE": self.tmp.name})
        self.c = self.app.test_client()

    def tearDown(self):
        os.unlink(self.tmp.name)

    def register(self, client=None, name="alice", pw="secret1"):
        client = client or self.c
        return client.post("/register", data={"username": name, "password": pw,
                                              "csrf": csrf(client, "/register")})

    def test_pages_load(self):
        for path in ["/", "/learn", "/puzzles", "/play", "/progress", "/login", "/register",
                     "/learn/board-and-pieces"]:
            self.assertEqual(self.c.get(path).status_code, 200, path)
        self.assertEqual(self.c.get("/learn/nope").status_code, 404)

    def test_content_api(self):
        self.assertEqual(len(self.c.get("/api/lessons").get_json()), 12)
        self.assertEqual(len(self.c.get("/api/puzzles").get_json()), 81)

    def test_navigation_counts_and_local_artwork(self):
        home = self.c.get("/").get_data(as_text=True)
        self.assertIn("4</strong> AI levels", home)
        self.assertIn("Tactical puzzles", home)
        self.assertIn('aria-controls="site-menu"', home)
        self.assertIn("/static/icons/sprite.svg#book-open", home)
        play = self.c.get("/play").get_data(as_text=True)
        self.assertIn('name="level" value="4"', play)
        self.assertIn('value="chessnut"', play)
        for asset in ("icons/sprite.svg", "pieces/chessnut/wN.svg",
                      "pieces/chessnut/bB.svg", "pieces/chessnut/LICENSE.txt"):
            self.assertEqual(self.c.get("/static/" + asset).status_code, 200)

    def test_register_login_logout(self):
        r = self.register()
        self.assertEqual(r.status_code, 302)
        self.assertTrue(self.c.get("/api/me").get_json()["logged_in"])
        self.c.post("/logout", data={"csrf": csrf(self.c, "/learn")})
        self.assertFalse(self.c.get("/api/me").get_json()["logged_in"])
        r = self.c.post("/login", data={"username": "alice", "password": "secret1",
                                         "csrf": csrf(self.c)})
        self.assertEqual(r.status_code, 302)
        r = self.c.post("/login", data={"username": "alice", "password": "wrong",
                                         "csrf": csrf(self.c)})
        self.assertEqual(r.status_code, 401)

    def test_register_validation(self):
        self.assertEqual(self.register(name="a!", pw="secret1").status_code, 400)
        self.assertEqual(self.register(name="bobby", pw="123").status_code, 400)
        self.assertEqual(self.register(name="carol").status_code, 302)
        other = self.app.test_client()
        self.assertEqual(self.register(other, name="carol").status_code, 400)  # duplicate

    def test_csrf_required(self):
        r = self.c.post("/register", data={"username": "mallory", "password": "secret1"})
        self.assertEqual(r.status_code, 400)
        self.assertFalse(self.c.get("/api/me").get_json()["logged_in"])

    def test_password_is_hashed(self):
        self.register()
        import sqlite3
        db = sqlite3.connect(self.tmp.name)
        try:
            row = db.execute("SELECT password_hash FROM users").fetchone()
        finally:
            db.close()
        self.assertNotIn("secret1", row[0])

    def test_progress_requires_login(self):
        self.assertEqual(self.c.get("/api/progress").status_code, 401)
        self.assertEqual(self.c.post("/api/progress/lesson", json={"lesson_id": "x"}).status_code, 401)

    def test_progress_flow(self):
        self.register()
        self.assertEqual(self.c.post("/api/progress/lesson", json={"lesson_id": "board-and-pieces"}).status_code, 200)
        self.c.post("/api/progress/lesson", json={"lesson_id": "board-and-pieces"})  # idempotent
        self.assertEqual(self.c.post("/api/progress/lesson", json={"lesson_id": "bogus"}).status_code, 400)
        self.c.post("/api/progress/puzzle", json={"puzzle_id": "p01", "solved": False})
        self.c.post("/api/progress/puzzle", json={"puzzle_id": "p01", "solved": True})
        self.assertEqual(self.c.post("/api/progress/puzzle", json={"puzzle_id": "zzz", "solved": True}).status_code, 400)
        g = {"result": "win", "level": 2, "color": "white", "moves": 31}
        self.assertEqual(self.c.post("/api/progress/game", json=g).status_code, 200)
        self.assertEqual(self.c.post("/api/progress/game", json={**g, "level": 4}).status_code, 200)
        self.assertEqual(self.c.post("/api/progress/game", json={**g, "result": "cheat"}).status_code, 400)
        self.assertEqual(self.c.post("/api/progress/game", json={**g, "level": 9}).status_code, 400)
        d = self.c.get("/api/progress").get_json()
        self.assertEqual(d["lessons"]["done"], ["board-and-pieces"])
        self.assertEqual(d["puzzles"]["solved"], 1)
        self.assertEqual(d["puzzles"]["detail"]["p01"], {"solved": True, "attempts": 2})
        self.assertEqual(d["games"]["counts"], {"win": 2, "loss": 0, "draw": 0})

    def test_users_are_isolated(self):
        self.register(name="alice")
        self.c.post("/api/progress/lesson", json={"lesson_id": "board-and-pieces"})
        other = self.app.test_client()
        self.register(other, name="bobby")
        self.assertEqual(other.get("/api/progress").get_json()["lessons"]["done"], [])

    def test_sql_injection_attempt(self):
        r = self.c.post("/login", data={"username": "' OR 1=1 --", "password": "x",
                                         "csrf": csrf(self.c)})
        self.assertEqual(r.status_code, 401)


if __name__ == "__main__":
    unittest.main()
