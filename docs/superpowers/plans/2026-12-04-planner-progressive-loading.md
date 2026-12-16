# Planner Progressive Loading Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show Planner's board after its core data loads, then fetch auxiliary data in two smaller stages.

**Architecture:** Add a small, testable stage orchestrator that runs requests concurrently within each stage and waits between stages. The page renders after works and tasks, enriches after types and users, and refreshes after schedule and predecessor data; the loading status reports progress and errors.

**Tech Stack:** Browser JavaScript, HTML, Node.js built-in `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-04-planner-progressive-loading-design.md`

## Global Constraints

- Load no more than two initial API resources concurrently in each stage.
- Render the board after works and tasks, then update it after each later stage.
- Keep the individual API endpoints and existing cache in use; do not use the consolidated planner endpoint.
- Keep create/edit actions unavailable until the data required by the form is ready.
- Do not suppress or reword the existing write-timeout error.

## Review Focus

- A later-stage request rejects after the board is visible: continue rendering usable data and show a visible failure status; test that the next stage still runs.
- The first-stage requests are still pending: do not start a later stage or report completion; test the stage-order boundary.
- A user attempts to edit before form data is ready: keep the action gated until the final stage; verify in page-level validation.
- A stage completes with an empty result: preserve existing empty-state rendering and do not leave the loading status stuck; verify in page-level validation.
- Existing filter or selected-work state is changed before a later render: preserve it when refreshing; verify in page-level validation.

---

### Task 1: Add staged Planner initialization

**Files:**
- Create: `js/planner-loader.js`
- Modify: `js/planner.js`
- Modify: `pages/planner.html`
- Modify: `service-worker.js`
- Test: `tests/planner-loader.test.js`

**Interfaces:**
- Produces: browser global `executarEtapasPlanner(etapas)`, also exported via CommonJS for tests. Each `etapa` contains `carregar` (an array of async loaders) and `aposCarregar` (an async callback receiving the settled results). Stages run in order; loaders within one stage run concurrently; a rejected loader does not prevent later stages.
- Consumes: the existing six Planner loaders and their current state/rendering functions.

- [x] **Step 1: Write the failing tests**

Add tests that verify (a) the second stage does not start until the first stage's loaders settle, (b) each stage's `aposCarregar` runs before the next stage starts, and (c) a rejected loader is passed to the stage callback without preventing later stages. Load the not-yet-created module conditionally so the RED run reports an assertion that the executor is missing, not a module-load error.

- [x] **Step 2: Run the tests and confirm they fail**

Run: `node --test tests/planner-loader.test.js`
Expected: FAIL with the test assertion that `executarEtapasPlanner` is not yet available.

- [x] **Step 3: Implement `executarEtapasPlanner(etapas)` in `js/planner-loader.js`**

Run each stage's loaders with `Promise.allSettled`, await its `aposCarregar` callback, then proceed to the next stage. Expose the function to the browser and CommonJS.

- [x] **Step 4: Run the tests and confirm they pass**

Run: `node --test tests/planner-loader.test.js`
Expected: all stage-order and rejection-continuation tests PASS.

- [x] **Step 5: Integrate the three stages in the Planner**

In `js/planner.js`, replace the single six-way `Promise.all` initialization with:
1. `carregarObrasAndamento` + `carregarTarefas`; render the works list and Kanban.
2. `carregarTiposTarefa` + `carregarResponsaveis`; prepare responsible selectors and refresh cards.
3. `carregarCronogramaTarefas` + `carregarTarefaPred`; update schedule availability and refresh cards.

Add a live loading-status element in `pages/planner.html`, update it at each stage, and show stage failures without removing already-rendered data. Update the six loaders so unsuccessful API results reject with their error instead of being silently converted into empty data; the orchestrator's settled results let the page report the failed stage and continue. Gate create/edit actions until the form's required data is ready. Load `planner-loader.js` before `planner.js` and add it to the service-worker precache list.

- [x] **Step 6: Verify the integrated page and existing tests**

Run: `node --test`
Expected: all existing and new tests PASS. Manually verify the first render occurs after works/tasks, later results update the existing board without resetting its selected work/filter, and a later-stage failure leaves the board visible with a readable status.

- [x] **Step 7: Leave the changes uncommitted**

Keep the completed files in the approved `Desktop\gestao_v2` folder. Do not create a commit; the user explicitly requested in-place work without a commit.
