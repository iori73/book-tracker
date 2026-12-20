// Book metadata lookup: openBD (ISBN, Japanese books) then Google Books.
// Only the title / ISBN is sent; no personal data.

export async function lookupIsbn(isbn) {
  const clean = String(isbn).replace(/[^0-9X]/gi, '');
  try {
    const r = await fetch(`https://api.openbd.jp/v1/get?isbn=${clean}`);
    const [hit] = await r.json();
    if (hit?.summary) {
      return {
        title: hit.summary.title,
        author: hit.summary.author?.replace(/／著|／編|／訳|著$/g, '').replace(/\s*[／/]\s*/g, ', '),
        isbn: clean,
      };
    }
  } catch {
    /* fall through */
  }
  return lookupGoogle(`isbn:${clean}`);
}

export async function lookupTitle(title) {
  return (await lookupNdl(title)) ?? lookupGoogle(`intitle:${title}`);
}

// 国立国会図書館サーチ OpenSearch: free, no key, good for Japanese books.
async function lookupNdl(title) {
  try {
    const url = `https://ndlsearch.ndl.go.jp/api/opensearch?title=${encodeURIComponent(title)}&cnt=1`;
    let r;
    for (let i = 0; i < 4; i++) {
      r = await fetch(url);
      if (r.status !== 429) break;
      await new Promise((ok) => setTimeout(ok, 2000 * (i + 1)));
    }
    if (!r.ok) return null;
    const xml = await r.text();
    const item = xml.split('<item>')[1];
    if (!item) return null;
    const pick = (re) => (item.match(re) ?? [])[1];
    const creators = [...item.matchAll(/<dc:creator>([^<]+)<\/dc:creator>/g)]
      .map((m) => ndlName(m[1]))
      .filter((a) => /[A-Za-z\u3040-\u30FF\u4E00-\u9FFF]/.test(a)); // no bare ids
    return {
      title: pick(/<title>([^<]+)<\/title>/)?.split(' : ')[0],
      author: creators.join(', '),
      isbn: pick(/<dc:identifier xsi:type="dcndl:ISBN">([^<]+)</)?.replace(/-/g, ''),
    };
  } catch {
    return null;
  }
}

async function lookupGoogle(q) {
  try {
    const r = await fetch(
      `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=1`,
    );
    const v = (await r.json()).items?.[0]?.volumeInfo;
    if (!v) return null;
    const isbn = v.industryIdentifiers?.find((i) => i.type === 'ISBN_13')?.identifier;
    return {
      title: [v.title, v.subtitle].filter(Boolean).join(' '),
      author: (v.authors ?? []).join(', '),
      isbn,
    };
  } catch {
    return null;
  }
}

/** "矢野, 憲一, 1938-" → "矢野憲一"; "Williams, Robin, 1953-" → "Robin Williams". */
export function ndlName(raw) {
  const parts = raw.split(/\s*,\s*/).filter((p) => p && !/^\d{4}-?(\d{4})?$/.test(p));
  if (/[A-Za-z]/.test(parts.join(''))) return parts.reverse().join(' ').trim();
  return parts.join('').trim();
}
