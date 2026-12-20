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
  return lookupGoogle(`intitle:${title}`);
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
