# How to publish Financial Model Studio so anyone can use it

Result: a public link like `https://sidvilas.github.io/finmodel-studio/` that anyone can open on a phone or laptop. Free. No server. Users' files never leave their browser.

You need: a free GitHub account. Nothing else for Option A (no software install).

---

## Option A: Publish from the browser (no install, about 10 minutes)

The build runs on GitHub's servers, so you do not need Node on your computer.

1. **Unzip** `finmodel-studio.zip` on your computer. You get a folder called `finmodel-studio`.
2. Go to github.com and sign in. Click **+** (top right) > **New repository**.
3. Name it `finmodel-studio`. Set it to **Public**. Click **Create repository**.
4. On the new empty repo page, click **uploading an existing file**.
5. Open the unzipped folder, select **everything inside it** (including the hidden `.github` folder) and drag it into the browser.
   - Do not upload a `node_modules` folder if you have one.
   - If the hidden `.github` folder will not drag in, see "Troubleshooting" below.
6. Scroll down, click **Commit changes**.
7. Go to the repo's **Settings > Pages**. Under **Build and deployment > Source**, choose **GitHub Actions**.
8. Go to the **Actions** tab. A run called "Deploy to GitHub Pages" starts by itself. Wait 2 to 3 minutes for the green tick.
   - If it did not start: open the run list, click "Deploy to GitHub Pages" > **Run workflow**.
9. Open `https://<your-github-username>.github.io/finmodel-studio/`. That is your public link.

## Option B: Publish from your computer (if you prefer a terminal)

Install Node 20 from nodejs.org and Git, then:

```
cd finmodel-studio
npm install
npm run build          # makes the dist/ folder
git init
git add .
git commit -m "FinModel Studio"
git branch -M main
git remote add origin https://github.com/<your-username>/finmodel-studio.git
git push -u origin main
```

Then do steps 7 to 9 above (Settings > Pages > GitHub Actions).

## Try it on your own computer first (optional)

```
cd finmodel-studio
npm install
npm run dev
```

Open the address it prints (usually http://localhost:5173).

---

## Make it your main site instead (sidvilas.github.io)

If you want it at the root address, name the repo exactly `sidvilas.github.io` in step 3. The link becomes `https://sidvilas.github.io/`. Only one repo can use that name, so skip this if the name is already used by another site.

## Make it easy for others to find and use

- Put the link in your LinkedIn post and CV.
- In the repo, click the gear next to **About** and paste the link under Website.
- Share the "Load Sample Data" tip: a new visitor can click it, pick a sample, press **Generate**, and get a finished Excel model and deck in about 10 seconds.
- Custom domain (optional): Settings > Pages > Custom domain.

## What users need

Only a modern browser (Chrome, Edge, Safari, Firefox). No account, no install. The AI key box is optional.

## Troubleshooting

- **Blank page after publishing:** make sure Settings > Pages > Source is "GitHub Actions", not "Deploy from a branch".
- **Actions run is red:** open it, click the failed step, and send me the error text.
- **`.github` folder will not upload:** on the repo page click **Add file > Create new file**, type `.github/workflows/deploy.yml` as the name, and paste the contents of that file from the zip.
- **Link gives 404 for a minute or two:** Pages needs a short time after the first deploy. Refresh.
- **Update the site later:** edit or re-upload files in the repo. Each change redeploys automatically.
