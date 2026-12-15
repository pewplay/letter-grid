#!/usr/bin/env python3
"""Build dict.js (shared word list of the PewPlay word games) from the hand-written lists in tools/words/.

Usage:  python3 tools/build-dict.py            # writes dict.js next to the tools/ folder
        python3 tools/build-dict.py --forms    # also prints every generated form (to review the rules)

Source format (tools/words/*.txt), one tag per line, words separated by spaces:
  N:  noun with a regular plural            V:  verb with regular forms (-s, -ed, -ing)
  NV: noun and verb                         A:  adjective (no forms)
  AC: adjective with -er / -est             O:  word with no forms (adverbs, mass nouns, ...)
  I:  base word followed by ALL its forms (irregular words: no rule is applied)
  R:  rare words: accepted, never proposed as an answer
Markers: "word+" doubles the last consonant of a verb (admit+ -> admitted), "word~" adds an -ly adverb.
Everything here was written by PewPlay; no external word list is used.
"""
import os
import re
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'words')
OUT = os.path.join(os.path.dirname(HERE), 'dict.js')
VOWELS = set('aeiou')


def is_cons(w, i):
    c = w[i]
    if c in VOWELS:
        return c == 'u' and i > 0 and w[i - 1] == 'q'   # "qu": the u works as a consonant
    if c == 'y':
        return i == 0 or w[i - 1] in VOWELS
    return True


def short_cvc(w):
    """One-syllable word ending consonant + single vowel + consonant (stop, plan, quit), not w/x/y."""
    if len(w) < 3 or w[-1] in 'wxy' or not is_cons(w, len(w) - 1) or is_cons(w, len(w) - 2):
        return False
    if len(w) >= 3 and not is_cons(w, len(w) - 3):
        return False
    groups, prev = 0, False
    for i in range(len(w)):
        v = not is_cons(w, i)
        if v and not prev:
            groups += 1
        prev = v
    return groups == 1


def sibilant(w):
    return w.endswith(('s', 'x', 'z', 'ch', 'sh'))


def cons_y(w):
    return len(w) >= 2 and w[-1] == 'y' and w[-2] not in VOWELS


def plural(w):
    if sibilant(w):
        return w + 'es'
    if cons_y(w):
        return w[:-1] + 'ies'
    return w + 's'


def third(w):
    if sibilant(w):
        return w + 'es'
    if cons_y(w):
        return w[:-1] + 'ies'
    if w.endswith('o') and not w.endswith(('oo', 'eo', 'io')):
        return w + 'es'
    return w + 's'


def past(w, dbl):
    if w.endswith('e'):
        return w + 'd'
    if cons_y(w):
        return w[:-1] + 'ied'
    if dbl or short_cvc(w):
        return w + w[-1] + 'ed'
    return w + 'ed'


def gerund(w, dbl):
    if w.endswith('ie'):
        return w[:-2] + 'ying'
    if w.endswith(('ee', 'ye', 'oe')):
        return w + 'ing'
    if w.endswith('e') and len(w) > 2:
        return w[:-1] + 'ing'
    if dbl or short_cvc(w):
        return w + w[-1] + 'ing'
    return w + 'ing'


def comparative(w):
    if w.endswith('e'):
        return w + 'r', w + 'st'
    if cons_y(w):
        return w[:-1] + 'ier', w[:-1] + 'iest'
    if short_cvc(w):
        return w + w[-1] + 'er', w + w[-1] + 'est'
    return w + 'er', w + 'est'


def adverb(w):
    if w.endswith('le') and len(w) > 3 and w[-3] not in VOWELS:
        return w[:-1] + 'y'
    if w.endswith('ll'):
        return w + 'y'
    if cons_y(w):
        return w[:-1] + 'ily'
    if w.endswith('ic'):
        return w + 'ally'
    return w + 'ly'


def main():
    show = '--forms' in sys.argv
    kinds = defaultdict(set)      # word -> {'N','V','A','AC','O'}
    marks = defaultdict(set)      # word -> {'+','~'}
    irregular = {}                # base -> forms
    rare = set()
    for name in sorted(os.listdir(SRC)):
        if not name.endswith('.txt'):
            continue
        for ln, line in enumerate(open(os.path.join(SRC, name), encoding='utf-8'), 1):
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            m = re.match(r'^(N|V|NV|A|AC|O|I|R):\s*(.*)$', line)
            if not m:
                sys.exit(f'{name}:{ln}: bad line: {line[:40]}')
            tag, rest = m.groups()
            words = rest.split()
            for w in words:
                if not re.fullmatch(r'[a-z]+[+~]*', w):
                    sys.exit(f'{name}:{ln}: bad word "{w}"')
            if tag == 'I':
                base = words[0]
                irregular.setdefault(base, set()).update(words)
                continue
            for raw in words:
                w = raw.rstrip('+~')
                marks[w].update(c for c in raw[len(w):])
                if tag == 'R':
                    rare.add(w)
                    kinds[w].add('O')
                for k in ({'NV': ('N', 'V')}.get(tag) or (tag,)):
                    if k != 'R':
                        kinds[w].add(k)
    forms = defaultdict(set)      # form -> set of bases
    base_words = set()
    for w, ks in kinds.items():
        base_words.add(w)
        forms[w].add(w)
        if w in irregular:
            continue
        dbl = '+' in marks[w]
        out = []
        if 'N' in ks:
            out.append(plural(w))
        if 'V' in ks:
            out += [third(w), past(w, dbl), gerund(w, dbl)]
            # travel -> traveled and travelled, cancel -> canceling and cancelling
            if not dbl and re.search(r'[^aeiou][aeio]l$', w) and not short_cvc(w):
                out += [w + 'led', w + 'ling']
        if 'AC' in ks:
            out += list(comparative(w))
        if '~' in marks[w]:
            out.append(adverb(w))
        for f in out:
            forms[f].add(w)
    for base, fs in irregular.items():
        base_words.add(base)
        for f in fs:
            forms[f].add(base)
    words = {w for w in forms if 3 <= len(w) <= 15}
    if show:
        for w in sorted(words):
            if w not in base_words:
                print(w, '<-', ','.join(sorted(forms[w])))
    by_len = defaultdict(list)
    for w in sorted(words):
        by_len[len(w)].append(w)
    common = sorted(w for w in base_words if 4 <= len(w) <= 8 and w not in rare
                    and kinds.get(w, {'N'}) != {'O'})
    rare_out = sorted(w for w in rare if w in words)
    raw = '{' + ', '.join(f'"{n}": "{"".join(by_len[n])}"' for n in sorted(by_len)) + '}'
    js = f"""// ================================================================
//  English word list for the PewPlay word games, written by PewPlay
//  (built by tools/build-dict.py from the hand-made lists in tools/words/).
//  Common words with their plurals, verb forms and comparatives;
//  no proper names and no rude words. Words are grouped by length.
//  COMMON: familiar base words (4–8 letters) used to pick puzzles.
//  RARE: words accepted as answers but never proposed as solutions.
// ================================================================
(function () {{
  'use strict';
  const RAW = {raw};
  const COMMON = "{' '.join(common)}";
  const RARE = new Set("{' '.join(rare_out)}".split(' ').filter(Boolean));
  const set = new Set();
  for (const k in RAW) {{ const n = +k, s = RAW[k]; for (let i = 0; i < s.length; i += n) set.add(s.slice(i, i + n)); }}
  const core = [...set].filter(w => !RARE.has(w));
  window.DICT = {{ has: w => set.has(w), words: set, core, isCore: w => set.has(w) && !RARE.has(w), common: COMMON.split(' ') }};
}})();
"""
    open(OUT, 'w', encoding='utf-8').write(js)
    counts = ' '.join(f'{n}:{len(by_len[n])}' for n in sorted(by_len))
    print(f'{len(base_words)} base words, {len(words)} words in all, {len(common)} common · {counts}', file=sys.stderr)


if __name__ == '__main__':
    main()
