/** Red and grey stripes. */
const PICTURE =
  'iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAACM0lEQVR42u3dQQkAMAwEwUiohDzqX0Ol1cXBwcAoCOz3MrsXKDVOAAIGBAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDFQF/M4CpQQMAgYEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMdAVsGht8ZgAEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMCBjIBGwaG3xmAAQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGMgEbBobfGYABAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDAgYyARsGht8ZgAEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMCBjIBGwaG3xmAAQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGMgEbBobfGYABAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDAgYyARsGht8ZgAEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMCBjIBGwaG3xmAAQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGIj4xH1DqplI61EAAAAASUVORK5CYII=';

/**
 * TEMPORARY, for the test site only, and never merged: a picture that is there until the moment in its
 * name ("<seconds>.png"), and then gone, in the words Storage has for it.
 */
export async function GET(_: Request, { params }: { params: Promise<{ until: string }> }) {
  const left = Number.parseInt((await params).until, 10) - Date.now() / 1000;
  if (!(left > 0 && left < 600))
    return Response.json({ statusCode: '404', error: 'not_found' }, { status: 400 });
  return new Response(Buffer.from(PICTURE, 'base64'), {
    headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600' },
  });
}
