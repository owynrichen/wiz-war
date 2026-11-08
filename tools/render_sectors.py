#!/usr/bin/env python3
"""Render data/boards/sectors.json as ASCII art and check reachability."""
import json, sys
from pathlib import Path

H = {"open": "   ", "wall": "---", "door": "==="}
V = {"open": " ", "wall": "|", "door": "D"}


def render(s):
    h, v = s["hWalls"], s["vWalls"]
    marks = {tuple(s["home"]): "H"}
    for t in s["treasureStarts"]:
        marks[tuple(t)] = "T"
    lines = []
    for r in range(6):
        lines.append("+" + "+".join(H[e] for e in h[r]) + "+")
        if r < 5:
            row = ""
            for c in range(5):
                row += V[v[r][c]] + " " + marks.get((c, r), ".") + " "
            lines.append(row + V[v[r][5]])
    return "\n".join(lines)


def unreachable(s):
    h, v = s["hWalls"], s["vWalls"]
    seen, stack = set(), [tuple(s["home"])]
    while stack:
        x, y = stack.pop()
        if (x, y) in seen:
            continue
        seen.add((x, y))
        for nx, ny, e in ((x + 1, y, v[y][x + 1]), (x - 1, y, v[y][x]), (x, y + 1, h[y + 1][x]), (x, y - 1, h[y][x])):
            if 0 <= nx < 5 and 0 <= ny < 5 and e != "wall":
                stack.append((nx, ny))
    exits = lambda x, y: any(e == "open" for e in (h[0][x] if y == 0 else None, h[5][x] if y == 4 else None, v[y][0] if x == 0 else None, v[y][5] if x == 4 else None))
    rest = [(x, y) for y in range(5) for x in range(5) if (x, y) not in seen]
    return rest, [p for p in rest if exits(*p)]


def main():
    path = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "data/boards/sectors.json")
    for s in json.loads(path.read_text())["sectors"]:
        print(f"{s['id']}  ({s['image']})")
        print(render(s))
        rest, ex = unreachable(s)
        if rest:
            print(f"  not reachable from home inside sector: {rest}; with perimeter exit: {ex}")
        print()


if __name__ == "__main__":
    main()
