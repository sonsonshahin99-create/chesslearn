"""ChessLearn - a web-based chess learning application (Flask + SQLite).

Server responsibilities: user accounts, serving lessons/puzzles, and storing
progress. Chess rules, the AI opponent and the board UI run in the browser.
"""
import json
import os
import re
import secrets
import sqlite3
from functools import wraps
from pathlib import Path

from flask import (Flask, abort, g, jsonify, redirect, render_template,
                   request, session, url_for)
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"


def load_json(name):
    with open(DATA_DIR / name, encoding="utf-8") as f:
        return json.load(f)


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.update(
        SECRET_KEY=os.environ.get("CHESSLEARN_SECRET", "dev-secret-change-me"),
        DATABASE=os.environ.get("CHESSLEARN_DATABASE", str(BASE_DIR / "chesslearn.db")),
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
    )

    @app.after_request
    def cache_static(response):
        if request.path.startswith('/static/'):
            response.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
        return response
    if test_config:
        app.config.update(test_config)

    lessons = load_json("lessons.json")
    puzzles = load_json("puzzles.json")
    ai_levels = load_json("ai_levels.json")
    lesson_ids = [l["id"] for l in lessons]
    puzzle_ids = [p["id"] for p in puzzles]

    # ------------------------------------------------------------ database
    def get_db():
        if "db" not in g:
            g.db = sqlite3.connect(app.config["DATABASE"])
            g.db.row_factory = sqlite3.Row
            g.db.execute("PRAGMA foreign_keys = ON")
        return g.db

    @app.teardown_appcontext
    def close_db(_exc):
        db = g.pop("db", None)
        if db is not None:
            db.close()

    def init_db():
        Path(app.config["DATABASE"]).parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(app.config["DATABASE"])
        with open(BASE_DIR / "schema.sql", encoding="utf-8") as f:
            db.executescript(f.read())
        db.commit()
        db.close()

    init_db()

    # ---------------------------------------------------------------- auth
    @app.before_request
    def load_user():
        g.user = None
        uid = session.get("user_id")
        if uid is not None:
            row = get_db().execute(
                "SELECT id, username FROM users WHERE id = ?", (uid,)).fetchone()
            if row is None:
                session.clear()
            else:
                g.user = row

    def api_login_required(view):
        @wraps(view)
        def wrapped(*a, **kw):
            if g.user is None:
                return jsonify(error="login_required"), 401
            return view(*a, **kw)
        return wrapped

    @app.after_request
    def security_headers(resp):
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("X-Frame-Options", "DENY")
        return resp

    USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,20}$")

    # --------------------------------------------------------------- pages
    def csrf_token():
        if "csrf" not in session:
            session["csrf"] = secrets.token_hex(16)
        return session["csrf"]

    def csrf_ok():
        sent = request.form.get("csrf", "")
        return bool(sent) and secrets.compare_digest(sent, session.get("csrf", ""))

    @app.context_processor
    def inject_user():
        return {"current_user": g.get("user"), "csrf_token": csrf_token}

    @app.route("/")
    def index():
        return render_template("index.html", lessons=lessons, puzzle_count=len(puzzles),
                               ai_level_count=len(ai_levels))

    @app.route("/learn")
    def learn():
        return render_template("learn.html", lessons=lessons)

    @app.route("/learn/<lesson_id>")
    def lesson(lesson_id):
        item = next((l for l in lessons if l["id"] == lesson_id), None)
        if item is None:
            abort(404)
        idx = lesson_ids.index(lesson_id)
        nxt = lessons[idx + 1]["id"] if idx + 1 < len(lessons) else None
        return render_template("lesson.html", lesson=item, next_id=nxt)

    @app.route("/puzzles")
    def puzzles_page():
        return render_template("puzzles.html")

    @app.route("/play")
    def play():
        return render_template("play.html", ai_levels=ai_levels)

    @app.route("/progress")
    def progress_page():
        return render_template("progress.html")

    @app.route("/register", methods=["GET", "POST"])
    def register():
        error = None
        if request.method == "POST":
            username = request.form.get("username", "").strip()
            password = request.form.get("password", "")
            if not csrf_ok():
                error = "Your session expired. Please try again."
            elif not USERNAME_RE.match(username):
                error = "Username must be 3-20 characters: letters, digits, _ . -"
            elif len(password) < 6:
                error = "Password must be at least 6 characters."
            else:
                db = get_db()
                try:
                    cur = db.execute(
                        "INSERT INTO users (username, password_hash) VALUES (?, ?)",
                        (username, generate_password_hash(password)))
                    db.commit()
                except sqlite3.IntegrityError:
                    error = "That username is already taken."
                else:
                    session.clear()
                    session["user_id"] = cur.lastrowid
                    return redirect(url_for("progress_page"))
        return render_template("register.html", error=error), (400 if error else 200)

    @app.route("/login", methods=["GET", "POST"])
    def login():
        error = None
        if request.method == "POST":
            username = request.form.get("username", "").strip()
            password = request.form.get("password", "")
            row = get_db().execute(
                "SELECT id, password_hash FROM users WHERE username = ?",
                (username,)).fetchone()
            if not csrf_ok():
                error = "Your session expired. Please try again."
            elif row and check_password_hash(row["password_hash"], password):
                session.clear()
                session["user_id"] = row["id"]
                return redirect(url_for("progress_page"))
            else:
                error = "Wrong username or password."
        return render_template("login.html", error=error), (401 if error else 200)

    @app.route("/logout", methods=["POST"])
    def logout():
        if not csrf_ok():
            abort(400)
        session.clear()
        return redirect(url_for("index"))

    # ----------------------------------------------------------------- API
    @app.route("/api/lessons")
    def api_lessons():
        return jsonify(lessons)

    @app.route("/api/puzzles")
    def api_puzzles():
        return jsonify(puzzles)

    @app.route("/api/me")
    def api_me():
        if g.user is None:
            return jsonify(logged_in=False)
        return jsonify(logged_in=True, username=g.user["username"])

    @app.route("/api/progress")
    @api_login_required
    def api_progress():
        db, uid = get_db(), g.user["id"]
        done_lessons = [r["lesson_id"] for r in db.execute(
            "SELECT lesson_id FROM lesson_progress WHERE user_id = ?", (uid,))]
        pz = {r["puzzle_id"]: {"solved": bool(r["solved"]), "attempts": r["attempts"]}
              for r in db.execute(
                  "SELECT puzzle_id, solved, attempts FROM puzzle_progress WHERE user_id = ?",
                  (uid,))}
        games = db.execute(
            "SELECT result, COUNT(*) AS n FROM games WHERE user_id = ? GROUP BY result",
            (uid,)).fetchall()
        counts = {"win": 0, "loss": 0, "draw": 0}
        for r in games:
            counts[r["result"]] = r["n"]
        recent = [dict(r) for r in db.execute(
            "SELECT result, level, color, moves, played_at FROM games "
            "WHERE user_id = ? ORDER BY id DESC LIMIT 10", (uid,))]
        return jsonify(
            username=g.user["username"],
            lessons={"done": done_lessons, "total": len(lesson_ids)},
            puzzles={"solved": sum(1 for v in pz.values() if v["solved"]),
                     "total": len(puzzle_ids), "detail": pz},
            games={"counts": counts, "recent": recent},
        )

    @app.route("/api/progress/lesson", methods=["POST"])
    @api_login_required
    def api_lesson_done():
        data = request.get_json(silent=True) or {}
        lid = data.get("lesson_id")
        if lid not in lesson_ids:
            return jsonify(error="unknown_lesson"), 400
        db = get_db()
        db.execute("INSERT OR IGNORE INTO lesson_progress (user_id, lesson_id) VALUES (?, ?)",
                   (g.user["id"], lid))
        db.commit()
        return jsonify(ok=True)

    @app.route("/api/progress/puzzle", methods=["POST"])
    @api_login_required
    def api_puzzle_result():
        data = request.get_json(silent=True) or {}
        pid, solved = data.get("puzzle_id"), bool(data.get("solved"))
        if pid not in puzzle_ids:
            return jsonify(error="unknown_puzzle"), 400
        db, uid = get_db(), g.user["id"]
        db.execute("INSERT OR IGNORE INTO puzzle_progress (user_id, puzzle_id) VALUES (?, ?)",
                   (uid, pid))
        db.execute("UPDATE puzzle_progress SET attempts = attempts + 1 "
                   "WHERE user_id = ? AND puzzle_id = ?", (uid, pid))
        if solved:
            db.execute("UPDATE puzzle_progress SET solved = 1, "
                       "solved_at = COALESCE(solved_at, datetime('now')) "
                       "WHERE user_id = ? AND puzzle_id = ?", (uid, pid))
        db.commit()
        return jsonify(ok=True)

    @app.route("/api/progress/game", methods=["POST"])
    @api_login_required
    def api_game_result():
        data = request.get_json(silent=True) or {}
        result, color = data.get("result"), data.get("color")
        level, moves = data.get("level"), data.get("moves")
        if (result not in ("win", "loss", "draw") or color not in ("white", "black")
                or level not in [item["id"] for item in ai_levels] or not isinstance(moves, int)
                or isinstance(moves, bool) or not 0 <= moves <= 1000):
            return jsonify(error="invalid_game"), 400
        db = get_db()
        db.execute("INSERT INTO games (user_id, result, level, color, moves) "
                   "VALUES (?, ?, ?, ?, ?)", (g.user["id"], result, level, color, moves))
        db.commit()
        return jsonify(ok=True)

    return app


app = create_app()

if __name__ == "__main__":
    app.run(debug=os.environ.get("FLASK_DEBUG") == "1", host="0.0.0.0",
            port=int(os.environ.get("PORT", "5000")))
