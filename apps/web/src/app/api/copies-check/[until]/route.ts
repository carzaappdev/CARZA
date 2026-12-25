/** Red and grey stripes, and plain grey. */
const STRIPES =
  'iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAACM0lEQVR42u3dQQkAMAwEwUiohDzqX0Ol1cXBwcAoCOz3MrsXKDVOAAIGBAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDFQF/M4CpQQMAgYEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMdAVsGht8ZgAEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMCBjIBGwaG3xmAAQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGMgEbBobfGYABAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDAgYyARsGht8ZgAEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMCBjIBGwaG3xmAAQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGMgEbBobfGYABAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDAgYyARsGht8ZgAEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMCBjIBGwaG3xmAAQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGIj4xH1DqplI61EAAAAASUVORK5CYII=';
const GREY =
  'iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAACCUlEQVR42u3TQQkAAAwDsUqv9HrYb5BIOLgUeCsSgIEBAwMGBgMDBgYMDBgYDAwYGDAwGBgwMGBgwMBgYMDAgIEBA4OBAQMDBgYDAwYGDAwYGAwMGBgwMGBgMDBgYMDAYGDAwICBAQODgQEDAwYGAwMGBgwMGBgMDBgYMDBgYDAwYGDAwGBgwMCAgQEDg4EBAwMGBgwMBgYMDBgYDAwYGDAwYGAwMGBgwMCAgcHAgIEBA4OBAQMDBgYMDAYGDAwYGAwMGBgwMGBgMDBgYMDAgIHBwICBAQODgQEDAwYGDAwGBgwMGBgwMBgYMDBgYDAwYGDAwICBwcCAgQEDAwYGAwMGBgwMBgYMDBgYMDAYGDAwYGAwMGBgwMCAgcHAgIEBAwMGBgMDBgYMDAYGDAwYGDAwGBgwMGBgwMBgYMDAgIHBwICBAQMDBgYDAwYGDAwGBgwMGBgwMBgYMDBgYMDAYGDAwICBwcCAgQEDAwYGAwMGBgwMGBgMDBgYMDAYGDAwYGDAwGBgwMCAgQEDg4EBAwMGBgMDBgYMDBgYDAwYGDAwGBgwMGBgwMBgYMDAgIEBA4OBAQMDBgYDAwYGDAwYGAwMGBgwMGBgMDBgYMDAYGDAwICBAQODgQEDAwYGDAwGBgwMGBgMDBgYMDBgYDAwYGDAwGBgwMCAgQEDg4EBAwMGBgwMBgYMDNwN1UUaX81Y338AAAAASUVORK5CYII=';

/**
 * TEMPORARY, for the test site only, and never merged: a picture that is there until the moment in its
 * name. Then "<seconds>.png" is gone, in the words Storage has for it, and "<seconds>r.png" is another
 * picture. Says in the log who asked and what they got.
 */
export async function GET(request: Request, { params }: { params: Promise<{ until: string }> }) {
  const { until } = await params;
  const left = Number.parseInt(until, 10) - Date.now() / 1000;
  if (Math.abs(left) > 3600) return new Response(null, { status: 404 });
  const tag = left > 0 ? '"stripes"' : until.endsWith('r.png') ? '"grey"' : null;
  const same = tag !== null && request.headers.get('if-none-match') === tag;
  console.log(
    `copies-check ${until} asked by ${request.headers.get('user-agent')?.slice(0, 40)}, has ${request.headers.get('if-none-match')}: ${tag ? (same ? 304 : `200 ${tag}`) : 400}`,
  );
  if (!tag) return Response.json({ statusCode: '404', error: 'not_found' }, { status: 400 });
  const headers = {
    etag: tag,
    'content-type': 'image/png',
    'cache-control': 'public, max-age=3600',
    'vercel-cdn-cache-control': 'no-store',
  };
  if (same) return new Response(null, { status: 304, headers });
  return new Response(Buffer.from(left > 0 ? STRIPES : GREY, 'base64'), { headers });
}
