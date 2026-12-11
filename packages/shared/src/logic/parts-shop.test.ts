import { describe, expect, it } from 'vitest';
import {
  isPartLink,
  isSameSite,
  isWebAddress,
  parsePartPrice,
  partPriceField,
  siteHost,
  siteLabel,
} from './parts-shop';

describe('parsePartPrice', () => {
  it('reads a price as people type it, in cents', () => {
    expect(parsePartPrice('675')).toBe(67_500);
    expect(parsePartPrice('89.5')).toBe(8_950);
    expect(parsePartPrice('89.50')).toBe(8_950);
    expect(parsePartPrice(' $1,299.99 ')).toBe(129_999);
    expect(parsePartPrice('$ 12')).toBe(1_200);
    expect(parsePartPrice('0.05')).toBe(5);
    expect(parsePartPrice('1,000,000')).toBe(100_000_000);
  });

  it('refuses what is not a price', () => {
    for (const text of [
      '',
      'free',
      '-5',
      '12.345',
      '1,23',
      '12,34.00',
      '1e3',
      '12 dollars',
      '.50',
      '12.',
      '$',
      '１２',
    ]) {
      expect(parsePartPrice(text), text).toBeNull();
    }
  });

  it('keeps cents exact where floating point would not', () => {
    expect(parsePartPrice('19.99')).toBe(1_999);
    expect(parsePartPrice('0.29')).toBe(29);
    expect(parsePartPrice('1,005.10')).toBe(100_510);
  });
});

describe('partPriceField', () => {
  it('shows a stored price the way it is typed back in', () => {
    expect(partPriceField(67_500)).toBe('675');
    expect(partPriceField(8_950)).toBe('89.50');
    expect(parsePartPrice(partPriceField(129_999))).toBe(129_999);
  });
});

describe('siteHost', () => {
  it('is the host, lower-cased, without one leading www.', () => {
    expect(siteHost('https://www.Example.com/shop?x=1')).toBe('example.com');
    expect(siteHost('http://example.com')).toBe('example.com');
    expect(siteHost('https://shop.example.co.uk/a/b#c')).toBe('shop.example.co.uk');
    expect(siteHost('  https://example.com  ')).toBe('example.com');
    expect(siteHost('https://www.www.example.com')).toBe('www.example.com');
    expect(siteHost('https://www.com')).toBe('www.com');
  });

  it('is null for anything that is not a plain web address', () => {
    for (const address of [
      null,
      undefined,
      '',
      'example.com',
      'ftp://example.com',
      'javascript:alert(1)',
      'https://',
      'https://localhost',
      'https://example',
      'https://1.2.3.4/x',
      'https://[::1]/x',
      'https://example.com:8443/x',
      'https://user@example.com/x',
      'https://user:pw@example.com/x',
      'https://example.com./x',
      'https://.example.com/x',
      'https://exa mple.com/x',
      'https://example%2ecom/x',
      'https://example。com/x',
      'https://-example.com/x',
      'https://example-.com/x',
      'https://example.com\\@evil.com/x',
    ]) {
      expect(siteHost(address), String(address)).toBeNull();
    }
  });
});

describe('isSameSite', () => {
  const site = 'https://www.torquehouse.example';

  it('accepts the business’s own host, with or without www', () => {
    expect(isSameSite('https://torquehouse.example/products/1', site)).toBe(true);
    expect(isSameSite('https://www.torquehouse.example/products/1', site)).toBe(true);
    expect(isSameSite('https://TorqueHouse.example/x', 'http://torquehouse.example')).toBe(true);
    expect(isSameSite('https://torquehouse.example', `${site}/`)).toBe(true);
  });

  it('refuses every other site, however alike it looks: a subdomain is another site', () => {
    for (const url of [
      'https://shop.torquehouse.example/p?id=1',
      'https://l.torquehouse.example/l.php?u=https://evil.example',
      'https://torquehouse.example.evil.com/products/1',
      'https://evil-torquehouse.example/products/1',
      'https://eviltorquehouse.example/products/1',
      'https://example/products/1',
      'https://evil.com/?next=https://torquehouse.example',
      'https://evil.com/#@torquehouse.example',
      'https://evil.com/torquehouse.example',
      'https://torquehouse.example@evil.com/x',
      'https://torquehouse.example:443@evil.com/x',
      'https://evil.com\\@torquehouse.example/x',
    ]) {
      expect(isSameSite(url, site), url).toBe(false);
    }
    // Every site under a suffix is not one site.
    expect(isSameSite('https://evil.co.uk/x', 'https://www.co.uk')).toBe(false);
  });

  it('keeps a business on a shared site to its own page and what is under it', () => {
    const store = 'https://www.market.example/str/torque-house/';
    for (const url of [
      'https://www.market.example/str/torque-house',
      'https://market.example/str/torque-house/item-1?ref=carza',
      'https://market.example/str/torque-house#prices',
    ]) {
      expect(isSameSite(url, store), url).toBe(true);
    }
    for (const url of [
      'https://market.example/',
      'https://market.example/itm/someone-elses-listing',
      'https://market.example/str/torque-house-outlet',
      'https://market.example/str/Torque-House/item-1',
      'https://market.example/str',
      'https://market.example/?page=/str/torque-house/',
      'https://l.market.example/str/torque-house/redirect?u=https://evil.example',
    ]) {
      expect(isSameSite(url, store), url).toBe(false);
    }
  });

  it('is false for a business with no website, or a website that is not an address', () => {
    expect(isSameSite('https://torquehouse.example/x', null)).toBe(false);
    expect(isSameSite('https://torquehouse.example/x', '')).toBe(false);
    expect(isSameSite('https://torquehouse.example/x', 'torquehouse.example')).toBe(false);
  });
});

describe('siteLabel', () => {
  it('names the part of the web that is the business’s own', () => {
    expect(siteLabel('https://www.torquehouse.example/')).toBe('torquehouse.example');
    expect(siteLabel('https://www.market.example/str/torque-house/?x=1')).toBe(
      'market.example/str/torque-house',
    );
    expect(siteLabel(null)).toBeNull();
    expect(siteLabel('not an address')).toBeNull();
  });
});

describe('isWebAddress', () => {
  it('is an http(s) address on a plain host that reads only one way', () => {
    expect(isWebAddress('https://torquehouse.example')).toBe(true);
    expect(isWebAddress('http://www.torquehouse.example/shop?x=1')).toBe(true);
    for (const address of [
      'https://torquehouse.example\\@evil.example',
      'https://torquehouse.example@evil.example',
      'https://torquehouse.example/a b',
      'https://torquehouse.example/a\nb',
      'https://torquehouse.example/café',
      'https://torquehouse.example:8443',
      'torquehouse.example',
    ]) {
      expect(isWebAddress(address), address).toBe(false);
    }
  });
});

describe('isPartLink', () => {
  it('is a full https address on a plain host', () => {
    expect(isPartLink('https://torquehouse.example/products/cobb-accessport')).toBe(true);
    expect(isPartLink('https://torquehouse.example/p?id=12&ref=carza#buy')).toBe(true);
    expect(isPartLink('https://torquehouse.example/v1.2/part.html?size=1.5')).toBe(true);
  });

  it('refuses plain http, other schemes, odd characters and anything too long', () => {
    for (const url of [
      'http://torquehouse.example/products/1',
      'HTTPS://torquehouse.example/products/1',
      'torquehouse.example/products/1',
      '//torquehouse.example/products/1',
      'javascript:alert(1)//https://torquehouse.example',
      'data:text/html,https://torquehouse.example',
      'https://torquehouse.example/a b',
      'https://torquehouse.example/a\tb',
      'https://torquehouse.example/a\nb',
      'https://torquehouse.example/a\\b',
      'https://torquehouse.example/a\u0000b',
      'https://torquehouse.example/a b',
      'https://torquehouse.example/café',
      'https://a.b',
      `https://torquehouse.example/${'a'.repeat(500)}`,
    ]) {
      expect(isPartLink(url), url).toBe(false);
    }
  });

  it('refuses a path that could climb out of where it says it is', () => {
    for (const url of [
      'https://market.example/str/torque-house/../../itm/1',
      'https://market.example/str/torque-house/./x',
      'https://market.example/str/torque-house/..',
      'https://market.example/str/torque-house/..?x=1',
      'https://market.example/str/torque-house/%2e%2e/itm/1',
      'https://market.example/str/torque-house/%2E%2E%2Fitm',
      'https://market.example/str/torque-house%2f..%2fitm',
      'https://market.example/str/torque-house/%5c..%5citm',
    ]) {
      expect(isPartLink(url), url).toBe(false);
    }
  });
});
