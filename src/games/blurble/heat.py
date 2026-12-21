"""Build the offline similarity tables for Blurble. Run from this directory.

Install numpy, onnxruntime and tokenizers==0.22.2 in a separate Python environment.
Run python heat.py /tmp/blurble-heat. Initial run downloads MiniLM and WordNet.
Append --endless to rebuild Endless practice neighbours after editing endless.json.
Append --vocabulary to rebuild the spelling dictionary.
The model stays on the editor's machine. Only the nearest words ship.
"""
from hashlib import sha256
from urllib.request import urlopen
from pathlib import Path
import json
import re
import sys
from zipfile import ZipFile

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

cache = Path(sys.argv[1])
cache.mkdir(exist_ok=True, parents=True)
base = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/'
sources = {
    'model.onnx': (base + 'onnx/model_quantized.onnx',
                   'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1'),
    'tokenizer.json': (base + 'tokenizer.json',
                       'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0'),
    'wordnet.zip': ('https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/wordnet.zip',
                    'cbda5ea6eef7f36a97a43d4a75f85e07fccbb4f23657d27b4ccbc93e2646ab59'),
}
for name, (url, digest) in sources.items():
    path = cache / name
    if not path.exists():
        with urlopen(url, timeout=90) as response:
            data = response.read()
        if sha256(data).hexdigest() != digest:
            sys.exit('Unexpected download for ' + name)
        path.write_bytes(data)
    elif sha256(path.read_bytes()).hexdigest() != digest:
        sys.exit('Unexpected cached file for ' + name)

options = ort.SessionOptions()
options.intra_op_num_threads = 2
model = ort.InferenceSession(str(cache / 'model.onnx'), options)
tokenizer = Tokenizer.from_file(str(cache / 'tokenizer.json'))
tokenizer.enable_padding()


def unit(x):
    return x / np.maximum(1e-8, np.linalg.norm(x, axis=1, keepdims=True))


def embed(words):
    batches = []
    for start in range(0, len(words), 128):
        tokens = tokenizer.encode_batch(words[start:start + 128])
        ids = np.array([t.ids for t in tokens], dtype=np.int64)
        mask = np.array([t.attention_mask for t in tokens], dtype=np.int64)
        out = model.run(None, {'input_ids': ids, 'attention_mask': mask,
                               'token_type_ids': np.zeros_like(ids)})[0]
        batches.append(unit((out * mask[:, :, None]).sum(1)).astype('float32'))
    return np.vstack(batches)


def vocabulary():
    words = set()
    with ZipFile(cache / 'wordnet.zip') as archive:
        for part in ('noun', 'verb', 'adj'):
            for line in archive.read('wordnet/index.' + part).decode().splitlines():
                if line.startswith(' '):
                    continue
                fields = line.split()
                word = fields[0].replace('_', ' ')
                if not re.fullmatch('[a-z]{2,16}( [a-z]{2,12})?', word):
                    continue
                tagged = int(fields[5 + int(fields[3])])
                if tagged or (part == 'noun' and ' ' not in word and
                              len(tokenizer.encode(word).ids) <= 4):
                    words.add(word)
    return sorted(words, key=lambda w: (len(w), w))


vectors = cache / 'words.npz'
if not vectors.exists():
    words = vocabulary()
    print('Encoding', len(words), 'words', flush=True)
    np.savez(vectors, words=words, matrix=embed(words))
data = np.load(vectors)
words, matrix = data['words'], data['matrix']
if '--vocabulary' in sys.argv:
    protected = sorted(w for w in words if len(w) >= 4 and ' ' not in w)
    Path('vocabulary.json').write_text(json.dumps(' '.join(protected)) + '\n')
    sys.exit()

book = Path('puzzles.ts').read_text().split('`')[1]
titles = [block.splitlines()[0].split('|')[0] for block in book.strip().split('\n\n')]
# Blend the title with the associations to disambiguate short words.
anchors = {}
for line in Path('associations.txt').read_text().splitlines():
    if line and not line.startswith('#'):
        title, *groups = line.split('|')
        anchors[title] = [group.split(',') for group in groups]
if set(anchors) != set(titles):
    sys.exit('Check puzzle titles in associations.txt: ' + str(set(anchors) ^ set(titles)))
center = matrix.mean(axis=0)
matrix = unit(matrix - center)
# Measure agreement between name and context. A vague link to one context
# should not beat a strong match to both. Keep actual scores, not just ranks.
def similarities(title_vectors, contexts):
    direct = title_vectors @ matrix.T
    context = unit(contexts) @ matrix.T
    combined = .45 * direct + .55 * context - .12 * np.abs(direct - context)
    return np.clip(np.rint((combined - .08) * 146), 1, 85).astype(int)


def pack(scores, size):
    top = np.argpartition(-scores, size)[:size]
    # Bucket once per distinct score to keep the download small.
    return '|'.join(str(int(s)) + ':' + ','.join(sorted(words[top[scores[top] == s]]))
                    for s in np.unique(scores[top])[::-1])


# Practice uses a smaller list per answer, loaded only when starting Endless.
if '--endless' in sys.argv:
    cards = [row.split('|') for row in json.loads(Path('endless.json').read_text())
             if not row.startswith('#')]
    ranked = []
    for start in range(0, len(cards), 64):
        batch = cards[start:start + 64]
        names = [card[0] for card in batch]
        associations = [f'{card[0]}: {card[1]}, {card[2]}' for card in batch]
        definitions = [card[3] for card in batch]
        context = unit(embed(associations) - center) + unit(embed(definitions) - center)
        for title, scores in zip(names, similarities(unit(embed(names) - center), context)):
            ranked.append(title + '|' + pack(scores, 240))
    Path('neighbours.txt').write_text('\n'.join(ranked) + '\n')
    sys.exit()

output = Path('heat.json')
existing = json.loads(output.read_text()) if output.exists() else {}
table = {}
for title in titles:
    groups = anchors[title]
    if title in existing and ':' in existing[title][0] and existing[title][1] == groups:
        table[title] = existing[title]
        continue
    positives = [word for group in groups[:3] for word in group]
    vectors = unit(embed([title] + positives) - center)
    scores = similarities(vectors[:1], vectors[1:].mean(0, keepdims=True))[0]
    table[title] = [pack(scores, 1200), groups]

# One line per puzzle keeps weekly edits reviewable.
rows = [json.dumps(title) + ': ' + json.dumps(row) for title, row in table.items()]
output.write_text('{\n' + ',\n'.join(rows) + '\n}\n')
