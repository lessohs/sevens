"""Run python3 scout.py to discover topics, or supply Wikipedia titles:
python3 scout.py Popcorn "Eiffel Tower"
Give it familiar nouns. Check the highest ranked leads in their original
context and references before writing original riddles and hints in puzzles.ts.
The output is research material, never shipped to players.
"""
from pathlib import Path
import random
import re
import sys
import time
from html.parser import HTMLParser
from urllib.parse import quote
from urllib.request import Request, urlopen


class Article(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paragraphs = []
        self.words = None
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style', 'sup'):
            self.hidden += 1
        if tag == 'p':
            self.words = []

    def handle_data(self, data):
        if self.words is not None and not self.hidden:
            self.words.append(data)

    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'sup'):
            self.hidden = max(0, self.hidden - 1)
        if tag == 'p' and self.words:
            self.paragraphs.append(' '.join(''.join(self.words).split()))
            self.words = None


# Reward a mix of mechanisms, contrasts, extremes, time and scale.
signals = [
    (4, r'only|unlike|instead|despite|even|without|surprisingly|accidentally'),
    (4, r'world.s|record|known to|oldest|largest|smallest|fastest|earliest'),
    (3, r'than|times|twice|equivalent|million|thousand|years ago'),
    (2, r'because|causes?|allows?|due to|able to|can|could'),
    (2, r'[0-9][\d,.]* (?!and|to|in|by|the)\w+'),
]


def leads(html):
    page = Article()
    page.feed(html)
    candidates = []
    for paragraph in page.paragraphs:
        for sentence in re.split(r'(?<=[.!?]) +(?=[A-Z])', paragraph):
            if not 45 <= len(sentence) <= 230 or sentence[-1] != '.':
                continue
            features = {i for i, (_, pattern) in enumerate(signals)
                        if re.search(r'\b(?:' + pattern + r')\b', sentence, re.I)}
            score = sum(signals[i][0] for i in features)
            if score:
                candidates.append((score, sentence, features))

    # Prefer fresh angles over several variations of the same record.
    chosen, seen, total = [], set(), 0
    while candidates and len(chosen) < 10:
        best = max(candidates, key=lambda c: c[0] + 3 * len(c[2] - seen))
        candidates.remove(best)
        score, sentence, features = best
        if sentence not in chosen:
            chosen.append(sentence)
            total += score
            seen.update(features)
    return total + 5 * len(seen), chosen


def fetch(url):
    req = Request(url, headers={'User-Agent': 'BlurbleScout/1.0 (https://github.com/lessohs/sevens)'})
    with urlopen(req, timeout=20) as response:
        return response.read().decode()


def discover():
    # Start from the editorially selected everyday-life index. Limit sampling
    # to sections with common physical objects, foods and places.
    html = fetch('https://en.wikipedia.org/wiki/Wikipedia:Vital_articles/Level/4/Everyday_life')
    slugs = re.findall(r'rel="mw:WikiLink" href="(?:https://en.wikipedia.org)?/wiki/([A-Za-z_]+)"', html)
    book = Path(__file__).with_name('puzzles.ts').read_text(encoding='utf-8')
    pool = set()
    for start, end in [('Clothing', 'Zipper'), ('Biscuit', 'Soft_drink'), ('Furniture', 'Sauna')]:
        if start not in slugs or end not in slugs:
            continue
        for slug in slugs[slugs.index(start):slugs.index(end)+1]:
            name = slug.replace('_', ' ')
            if name.count(' ') < 2 and name not in book and name != 'Nudity':
                pool.add(name)
    if not pool:
        sys.exit('No topics found in the index. Supply article titles as arguments.')
    return random.sample(sorted(pool), min(12, len(pool)))


def scout(titles):
    results = []
    for title in titles:
        url = 'https://en.wikipedia.org/wiki/' + quote(title.replace(' ', '_'))
        try:
            score, facts = leads(fetch(url))
            results.append((score, title, url, facts))
        except (OSError, UnicodeError) as error:
            print(title, error, file=sys.stderr)
        time.sleep(1)
    for score, title, url, facts in sorted(results, reverse=True):
        print(f'\n# {title} ({score}) {url}')
        for fact in facts:
            print('-', fact)
    if not any(row[0] for row in results):
        sys.exit('No leads. Check the titles and network connection.')


if __name__ == '__main__':
    scout(sys.argv[1:] or discover())
