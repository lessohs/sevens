# Sevens

A daily word game for phones and computers. Everyone gets the same letters each day, and you have six words to build, one minute each.

## What's here

- `public/index.html`: the whole game (one page)
- `public/words.txt`: the word list it checks words against (ENABLE, public domain)
- `wrangler.jsonc`: Cloudflare settings. It serves everything in `public/` as a website on the free plan, the same hosting Gambol uses.

## Putting it online (once)

1. In Cloudflare, go to **Workers & Pages → Create → Import a repository**, and pick this GitHub repo.
2. Leave the build command empty. Set the deploy command to `npx wrangler deploy`.
3. Deploy. You get an address like `sevens.<your-name>.workers.dev`.
4. Optional: to use your own domain, open the Worker's **Settings → Domains & Routes → Add → Custom domain**.

After that, every change pushed to the `main` branch goes live on its own.

## Trying it on your own computer

```bash
npm install
npm run dev     # opens at http://localhost:8787
```
