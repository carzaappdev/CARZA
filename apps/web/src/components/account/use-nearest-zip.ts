'use client';

import { useRef, useState } from 'react';
import { nearestZip } from '@/lib/actions/garage';

/**
 * A ZIP code field with "Use my location" beside it: the device's position becomes the nearest ZIP
 * code, which the member then saves or changes. For "Where do you drive?" in setup and on the
 * Marketplace.
 */
export function useNearestZip(initial = '') {
  const [zip, setZipValue] = useState(initial);
  // The place the device's position came to, or why it didn't come to one.
  const [located, setLocated] = useState<{ place?: string; error?: string } | null>(null);
  const [locating, setLocating] = useState(false);
  // How many times the ZIP code has been typed in: an answer that comes back after the member has
  // typed their own is theirs to ignore.
  const typed = useRef(0);

  function setZip(value: string) {
    typed.current += 1;
    setZipValue(value.replace(/\D/g, '').slice(0, 5));
    setLocated(null);
  }

  function locate() {
    const sorry = 'We couldn’t get your location. Enter your ZIP code instead.';
    if (!('geolocation' in navigator)) return setLocated({ error: sorry });
    setLocating(true);
    setLocated(null);
    const asked = typed.current;
    // The phone asks whether Carza may use its location here.
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        // About a kilometre is all the nearest ZIP code needs, so that is all that leaves the phone.
        const position = { lat: +coords.latitude.toFixed(2), lng: +coords.longitude.toFixed(2) };
        nearestZip(position)
          .then((result) => {
            if (typed.current !== asked) return;
            if (!result.ok) return setLocated({ error: result.error.message });
            setZipValue(result.data.postalCode);
            setLocated({ place: result.data.place });
          })
          .catch(() => {
            if (typed.current === asked) setLocated({ error: sorry });
          })
          .finally(() => setLocating(false));
      },
      () => {
        setLocating(false);
        setLocated({ error: sorry });
      },
      { maximumAge: 10 * 60 * 1000, timeout: 10_000 },
    );
  }

  return { zip, setZip, located, locating, locate };
}
