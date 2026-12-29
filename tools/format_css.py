"""One-off, dependency-free formatter for the project's small stylesheet."""

from pathlib import Path


def format_css(source):
    lines = []
    token = ""
    depth = 0
    parentheses = 0
    quote = None
    comment = False
    index = 0

    def flush(suffix=""):
        nonlocal token
        content = token.strip()
        if content:
            lines.append("  " * depth + content + suffix)
        token = ""

    while index < len(source):
        char = source[index]
        following = source[index + 1] if index + 1 < len(source) else ""
        if comment:
            token += char
            if char == "*" and following == "/":
                token += following
                index += 1
                comment = False
                flush()
        elif quote:
            token += char
            if char == "\\" and following:
                token += following
                index += 1
            elif char == quote:
                quote = None
        elif char == "/" and following == "*":
            flush()
            token = "/*"
            comment = True
            index += 1
        elif char in "\"'":
            quote = char
            token += char
        elif char == "(":
            parentheses += 1
            token += char
        elif char == ")":
            parentheses -= 1
            token += char
        elif parentheses == 0 and char == "{":
            flush(" {")
            depth += 1
        elif parentheses == 0 and char == ";":
            flush(";")
        elif parentheses == 0 and char == "}":
            flush()
            depth -= 1
            lines.append("  " * depth + "}")
            if depth == 0:
                lines.append("")
        elif char.isspace():
            if token and not token[-1].isspace():
                token += " "
        else:
            token += char
        index += 1

    return "\n".join(lines).rstrip() + "\n"


if __name__ == "__main__":
    css = Path(__file__).resolve().parent.parent / "static/css/style.css"
    css.write_text(format_css(css.read_text(encoding="utf-8")), encoding="utf-8")
