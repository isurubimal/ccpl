CCPL LIVE - FREE HOSTING GUIDE (Firebase + GitHub Pages). Total cost: LKR 0.

PART A - Firebase (live data and scorer logins)
1. Go to console.firebase.google.com, sign in with a Google account, click "Create a project", name it ccpl-live. Turn Google Analytics off.
2. Build > Firestore Database > Create database. Choose "Production mode" and a nearby location (asia-south1 Mumbai or asia-southeast1 Singapore).
3. Firestore > Rules tab: delete everything, paste the contents of firestore.rules, replace the three example emails with your real scorer emails, press Publish.
4. Build > Authentication > Get started > Sign-in method > Email/Password > Enable (leave "Email link" off).
5. Authentication > Users > Add user: create one email and password for each scorer (use the same emails as in the rules).
6. Project settings (gear icon) > General > "Your apps" > click the web icon </> > register app "ccpl". Copy the firebaseConfig values.
7. Open firebase-config.js in Notepad and paste apiKey, authDomain, projectId, appId. Save.

PART B - GitHub Pages (the public web address)
1. Create a free account at github.com, then New repository: name ccpl, Public.
2. "uploading an existing file": drag in ALL files from this folder (index.html, app.js, engine.js, style.css, ccpl.png, firebase-config.js). Commit.
3. Settings > Pages > Source: "Deploy from a branch", Branch: main, folder / (root), Save.
4. After about 1 minute your address is https://YOUR-NAME.github.io/ccpl/ - share this link with everyone. No sign-in needed to watch.

FIRST USE
1. Open the link, go to Admin, sign in with a scorer email.
2. Press "Create teams and fixtures" (once), then set the stream link, team names, colleges and squads (with photos). Press Save for each team.
3. Do a practice match, then use "Reopen / reset match" to clear it before match day.

NOTES
- Firebase free plan limits are far above one tournament day.
- Photos are shrunk and stored inside the database, so no paid storage is needed.
- Only signed-in scorers listed in the rules can change anything.
