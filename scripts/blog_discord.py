"""Notify Discord only after a new blog post appears in production RSS."""
import json
import os
import re
import subprocess
import time
import urllib.request
import xml.etree.ElementTree as ET

import yaml

ROOT = "src/content/blog/"
SITE = "https://topi-log.com"


def git(*args):
    return subprocess.check_output(["git", *args], text=True)


def published(ref):
    ids = set()
    for path in git("ls-tree", "-r", "--name-only", ref, "--", ROOT).splitlines():
        if not path.endswith(".md"):
            continue
        text = git("show", f"{ref}:{path}")
        meta = yaml.safe_load(re.split(r"^---\s*$", text, maxsplit=2, flags=re.M)[1])
        if meta.get("draft") is not True:
            ids.add(path[len(ROOT):-3])
    return ids


def feed():
    xml = subprocess.check_output(["curl", "-fsSL", "--max-time", "10", SITE + "/rss.xml"])
    items = ET.fromstring(xml).findall("./channel/item")
    return {item.findtext("link").rstrip("/"): item.findtext("title") for item in items}


def send(webhook, title, link):
    payload = {"content": f"📝 ブログを投稿しました！\n**{title}**\n{link}",
               "allowed_mentions": {"parse": []}}
    request = urllib.request.Request(webhook, json.dumps(payload).encode(),
                                     {"Content-Type": "application/json", "User-Agent": "DiscordBot (https://topi-log.com, 1.0)"})
    try:
        with urllib.request.urlopen(request, timeout=15):
            print("通知済み", link)
    except OSError as error:
        raise SystemExit(f"Discord送信失敗: {getattr(error, 'code', '通信エラー')}") from None


def main():
    current = published("HEAD")
    article = os.getenv("ARTICLE")
    if article:
        if article not in current:
            raise SystemExit("公開記事のIDを指定してください")
        targets = {article}
    else:
        targets = current - published(os.environ["BEFORE"])
    if not targets:
        return
    webhook = os.environ.get("DISCORD_WEBHOOK_URL", "")
    if not webhook.startswith("https://discord.com/api/webhooks/"):
        raise SystemExit("DISCORD_WEBHOOK_URL を確認してください")
    links = [f"{SITE}/articles/{slug}" for slug in sorted(targets)]
    deadline = time.monotonic() + 600
    while time.monotonic() < deadline:
        try:
            titles = feed()
            if all(titles.get(link) for link in links):
                break
        except (OSError, subprocess.CalledProcessError, ET.ParseError):
            pass
        time.sleep(20)
    else:
        raise SystemExit("本番RSSに記事が反映されませんでした")
    for link in links:
        send(webhook, titles[link], link)


if __name__ == "__main__":
    main()
