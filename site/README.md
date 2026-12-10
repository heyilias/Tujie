# TuJie landing page

A static page (`index.html`, `styles.css`, `main.js`, `assets/`). No build step, and it is in English and 中文.

## Before you upload

Open `main.js` and fill in `CONFIG` at the top:

- `DOWNLOAD_URL`: the installer link (for example a GitHub Releases asset, or `/download/TuJie-Setup.exe` uploaded next to the page). While it is empty, the download button asks visitors to join the list.
- `SIGNUP_ENDPOINT`: where the email form posts JSON `{email, language}`, for example a Formspree or Tally form, or a small PHP script on Hostinger.
- `CONTACT_EMAIL`: used instead (it opens the visitor's mail app) when there is no endpoint.

## Hosting on Hostinger

1. hPanel → Websites → your domain → File Manager → `public_html`.
2. Upload the contents of this folder: `index.html`, `styles.css` and `main.js` together with the `assets/` folder. This README can stay out.
3. Turn on the free SSL certificate for the domain (hPanel → Security → SSL).

## Preview locally

```
python -m http.server 8090 --directory site
```

Then open http://localhost:8090.

The screenshots in `assets/` are real captures from the app's self-test.
