import {
  UnsafeUrlError,
  assertAllowedUrl,
  isPrivateAddress,
  safeGetBuffer,
  safeGetImage,
} from './safe-fetch';

const publicIp = async () => ['93.184.216.34'];

function fakeFetch(handler: (url: string) => Response): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0]) => handler(String(input))) as typeof fetch;
}

describe('descarga segura de arte (SSRF)', () => {
  it('solo https y solo hosts de la lista cerrada', () => {
    expect(() => assertAllowedUrl('https://thumb.wikimedia.org/a.png')).not.toThrow();
    expect(() => assertAllowedUrl('https://thumb.wikimedia.org.evil.com/a.png')).toThrow(
      UnsafeUrlError
    );
    expect(() => assertAllowedUrl('http://upload.wikimedia.org/a.jpg')).toThrow(UnsafeUrlError);
    expect(() => assertAllowedUrl('https://evil.example.com/a.jpg')).toThrow(/fuera de la lista/);
    expect(() => assertAllowedUrl('https://upload.wikimedia.org.evil.com/a.jpg')).toThrow(
      UnsafeUrlError
    );
    expect(() => assertAllowedUrl('https://user:pw@upload.wikimedia.org/a.jpg')).toThrow(
      /credenciales/
    );
    expect(() => assertAllowedUrl('https://upload.wikimedia.org:8443/a.jpg')).toThrow(/Puerto/);
    expect(() => assertAllowedUrl('https://127.0.0.1/a.jpg')).toThrow(/IP/);
    expect(() =>
      assertAllowedUrl('https://cdn-images.dzcdn.net/images/artist/x/1.jpg')
    ).not.toThrow();
    expect(() => assertAllowedUrl('https://is3-ssl.mzstatic.com/image/a.jpg')).not.toThrow();
  });

  it('reconoce direcciones privadas', () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.5',
      '192.168.1.9',
      '172.20.1.1',
      '169.254.169.254',
      '::1',
      'fd00::1',
      '::ffff:10.1.1.1',
    ])
      expect(isPrivateAddress(ip)).toBe(true);
    expect(isPrivateAddress('93.184.216.34')).toBe(false);
  });

  it('rechaza un host de la lista que resuelve a una dirección privada', async () => {
    await expect(
      safeGetBuffer('https://upload.wikimedia.org/a.jpg', {
        resolve: async () => ['10.0.0.8'],
        fetchImpl: fakeFetch(() => new Response('x')),
      })
    ).rejects.toThrow(/privada/);
  });

  it('revisa cada redirección: una que salta a otro host se rechaza', async () => {
    const f = fakeFetch(
      () =>
        new Response(null, { status: 302, headers: { location: 'https://evil.example.com/x.jpg' } })
    );
    await expect(
      safeGetBuffer('https://upload.wikimedia.org/a.jpg', { resolve: publicIp, fetchImpl: f })
    ).rejects.toThrow(/fuera de la lista/);
  });

  it('sigue una redirección que se queda dentro de la lista', async () => {
    let n = 0;
    const f = fakeFetch((url) => {
      n++;
      return url.includes('/a.jpg')
        ? new Response(null, {
            status: 301,
            headers: { location: 'https://upload.wikimedia.org/b.jpg' },
          })
        : new Response(Buffer.from('ok'), {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
          });
    });
    const res = await safeGetImage('https://upload.wikimedia.org/a.jpg', {
      resolve: publicIp,
      fetchImpl: f,
    });
    expect(res.buffer.toString()).toBe('ok');
    expect(n).toBe(2);
  });

  it('solo acepta JPG, PNG o WebP', async () => {
    const f = fakeFetch(
      () => new Response('<svg/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } })
    );
    await expect(
      safeGetImage('https://upload.wikimedia.org/a.svg', { resolve: publicIp, fetchImpl: f })
    ).rejects.toThrow(/Tipo de contenido/);
  });

  it('corta una descarga que pasa del tamaño máximo', async () => {
    const f = fakeFetch(
      () =>
        new Response(Buffer.alloc(2000), { status: 200, headers: { 'content-type': 'image/png' } })
    );
    await expect(
      safeGetImage('https://upload.wikimedia.org/a.png', {
        resolve: publicIp,
        fetchImpl: f,
        maxBytes: 1000,
      })
    ).rejects.toThrow(/demasiado grande/);
  });
});
