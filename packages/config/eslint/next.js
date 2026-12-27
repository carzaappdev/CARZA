// Flat ESLint config for the Next.js app: Next's rules (react, hooks, a11y, import) + our base.
import { defineConfig } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import base from './base.js';

export default defineConfig(
  nextVitals,
  nextTs,
  base,
  {
    rules: {
      // Env vars are read only in src/env/* (validated). NODE_ENV is fine anywhere.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "MemberExpression[object.object.name='process'][object.property.name='env'][property.name!='NODE_ENV']",
          message: 'Import from "@/env/client" or "@/env/server" instead of reading process.env.',
        },
        {
          // Sent before the page's JavaScript has loaded, a form goes the browser's own way, and a GET
          // puts what was typed in the page's address, and from there in history and request logs. A
          // server action (`action={someAction}`) needs no method: React sends it as a POST itself.
          selector:
            "JSXOpeningElement[name.name='form']:not(:has(> JSXAttribute[name.name='method'][value.type='Literal'][value.value=/^(get|post)$/])):not(:has(> JSXAttribute[name.name='action'][value.type='JSXExpressionContainer'][value.expression.type=/^(Identifier|MemberExpression)$/]))",
          message:
            'Give every <form> method="post", or method="get" only for a search that belongs in the address. A server action (action={someAction}) needs none.',
        },
        {
          // A button can send its form another way than the form says.
          selector: 'JSXAttribute[name.name=/^form(Method|Action)$/]',
          message: "Let the form's own method say how it is sent.",
        },
        {
          // The buckets left out hold no pictures that a page shows.
          selector:
            "CallExpression[callee.property.name='remove'][callee.object.callee.property.name='from'][callee.object.callee.object.property.name='storage']:not([callee.object.arguments.0.value=/^(dealer-documents|removed-content)$/]):not([callee.object.arguments.0.object.name='VEHICLE_MODEL'])",
          message:
            'Use deleteFiles (lib/stored-files.ts): resized copies of a picture stay up for a month after it, unless they are cleared too.',
        },
      ],
    },
  },
  {
    files: ['src/env/**', '*.config.*', 'src/proxy.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
);
