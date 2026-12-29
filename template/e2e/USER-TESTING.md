# Browser user testing

`npm run e2e` starts the development server, then uses it as each role at 1280 and 390 wide. On demand, never on every change. It needs Playwright, which is not a
dependency: `npm install --no-save playwright && npx playwright install chromium`. Pictures go to `e2e/shots/`.

**Accounts**, all with the password `npm run dev` prints: `owner.north@`, `manager.north@`, `staff.north@`, `owner.south@` and `admin@example.com`.

**Covered**
| Who | What |
|---|---|
| Visitor | The front page shows published updates |
| Owner | Every page; add, publish and delete an update; leave with unsaved edits; settings; Ask Exampleco; the folded menu; coming back after a while |
| Staff | Sees only their pages; the others are refused |
| Administrator | Every console page; a new tenant; a switch |

**Always true**: no script error, no sideways scroll at 390, no page left on a load error, one `h1`.

A new feature adds its journey to `e2e/run.mjs`. A fixed defect adds the check that would have caught it.
