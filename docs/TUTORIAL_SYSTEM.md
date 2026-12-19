# StocksAI tutorials

Open **Tutorials** next to Command and Shortcuts in the Terminal, or use the Tutorials button on a small screen. Select a workspace lesson or expand **All other tutorials**. You can return to a saved lesson from the same menu. The homepage and other workspaces have no Tutorials entry point or onboarding prompt.

The [workspace education guide](education/README.md) contains the coverage map, content specifications, research references and browser review reports. The [target inventory](education/target-inventory.md) maps the taught controls to their spotlight selectors.

## How it works

The tutorial uses Driver.js for the spotlight and positioning. The controller supplies Back, Next, Exit tutorial and Finish tutorial. Lessons explain the feature, its purpose, the steps to use it and the expected result. Selected exercises check actual application state before enabling Next. There is no Skip exercise button.

Completion and resume positions are stored in the browser. Data-dependent controls may be unavailable until the relevant report, replay or provider is ready. In that case the lesson explains the prerequisite.

## Editing and verification

Edit the specifications in `docs/education/*.json` and the additional lessons in `src/tutorial/*-details.js`. Tour assembly lives in `src/tutorial/tours.js` and interaction handling in `src/tutorial/controller.js`.

Run `node scripts/education-inventory.mjs` to regenerate the inventory. Run `npm run build` and `npm test` for build and unit checks. With the local application and backend running, `node scripts/tutorial-qa.mjs` and `node scripts/education-research-qa.mjs` exercise browser navigation. See the [review reports](education/README.md#review-and-verification) for tested workflows and limitations.
