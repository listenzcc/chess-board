import argparse
import sys
import urllib.request
from pathlib import Path


def fetch(user: str, max_games: int, out_path: Path) -> None:
    url = (
        f"https://lichess.org/api/games/user/{user}"
        f"?max={max_games}&clocks=false&evals=false&opening=false"
    )
    request = urllib.request.Request(
        url,
        headers={
            "Accept": "application/x-chess-pgn",
            "User-Agent": "chess-board graph-builder/1.0",
        },
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    # Lichess 对大批量导出生成缓慢，流式写入避免整体超时
    size = 0
    with urllib.request.urlopen(request, timeout=300) as response, out_path.open("wb") as fh:
        while True:
            chunk = response.read(65536)
            if not chunk:
                break
            fh.write(chunk)
            size += len(chunk)
    payload = out_path.read_bytes()
    game_count = payload.count(b"[Event ")
    print(f"saved {game_count} games ({size} bytes) -> {out_path}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Download PGN games from Lichess")
    parser.add_argument("--user", default="Penguingm1")
    parser.add_argument("--max", type=int, default=80)
    parser.add_argument("--out", default="graph/data/games.pgn")
    args = parser.parse_args()
    fetch(args.user, args.max, Path(args.out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
