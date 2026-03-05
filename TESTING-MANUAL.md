# Manual Test Plan — Powerplay End-to-End

> **Scenario:** A VP/Director uses powerplay to lead a full-stack team that builds a web-based to-do list application.
> **Focus:** Happy path — verifying the complete workflow from setup through execution.

## Prerequisites

- Node.js >= 22 installed
- `pnpm` installed globally
- An AI provider API key (Anthropic recommended)
- Powerplay installed: `npm install -g @powerplay/cli`

---

## Phase 1: Initial Setup

### Test 1.1 — First-time initialization

- [ ] Run:
  ```bash
  powerplay init
  ```

**Expected:**

- [ ] Interactive wizard starts
- [ ] Prompts for provider selection (choose Anthropic or your preferred)
- [ ] Prompts for API key (or detects from environment/keychain)
- [ ] Prompts for model selection
- [ ] Prompts for team creation:
  - Domain selection (Engineering, Research, Content, Design, Marketing, Custom)
  - Preset selection (recommended preset marked)
  - Team name
- [ ] Prompts for project directives with domain-appropriate examples:
  - "What type of project?" (e.g., for Marketing: "product launch, ad campaign, SEO strategy")
  - "Tools or platforms?" (e.g., for Marketing: "HubSpot, Google Ads, Mailchimp")
- [ ] Shows "Next steps" at the end

- [ ] **Verify:** `powerplay config list` shows provider, model, and default-team configured.

### Test 1.2 — Create the full-stack team

- [ ] Run:
  ```bash
  powerplay team create --name todo-team --preset fullstack
  ```

**Expected:**

- [ ] Creates a team with 9 agents: Manager, Product Manager, Architect, 2 Developers, Frontend Dev, UX Designer, Graphic Designer, Tester
- [ ] Shows success message with team name

- [ ] **Verify:** `powerplay team show todo-team` displays all 9 agents with their roles.

### Test 1.3 — Set the team as active

- [ ] Run:

  ```bash
  powerplay team use todo-team
  ```

- [ ] **Expected:** `✓ Active team set to "todo-team".`
- [ ] **Verify:** `powerplay config get default-team` returns `todo-team`.

### Test 1.4 — Initialize project config

- [ ] Run:
  ```bash
  mkdir ~/todo-app && cd ~/todo-app
  powerplay init project
  ```

**Expected:**

- [ ] Prompts to select team (choose todo-team) or create a new one
- [ ] Creates `.powerplay.json` in the current directory
- [ ] Optionally override model/provider
- [ ] Prompts for project directives with domain-appropriate examples
  - Examples shown match the team's domain (e.g., Engineering → "web app, API, mobile app")

- [ ] **Verify:** `cat .powerplay.json` shows team name and config.

---

## Phase 2: Team Directives

### Test 2.1 — Set team-wide directives

- [ ] Run:

  ```bash
  powerplay directive add "Use TypeScript for all code"
  powerplay directive add "Follow React best practices with functional components and hooks"
  powerplay directive add "Use Tailwind CSS for styling"
  powerplay directive add "Write unit tests for all components"
  ```

- [ ] **Expected:** Each shows `✓ Directive added: <id>`

### Test 2.2 — List directives

- [ ] Run:

  ```bash
  powerplay directive list
  ```

- [ ] **Expected:** Shows all 4 directives with IDs and content.

---

## Phase 3: Planning

### Test 3.1 — Plan the project (interactive input)

- [ ] Run:

  ```bash
  powerplay plan
  ```

- [ ] When prompted, type:

  ```
  Build a web-based to-do list application with the following features:
  - User can add, edit, delete, and mark tasks as complete
  - Tasks are persisted in local storage
  - Clean, modern UI with responsive design
  - Filter tasks by status (all, active, completed)
  - Task count display showing remaining items
  ```

- [ ] Press Enter twice to submit.

**Expected:**

- [ ] Shows "Planning: ..." header with your objective
- [ ] Shows team name
- [ ] Streams the manager's thinking and task creation in real-time
- [ ] Displays a task table at the end with task numbers, truncated IDs, names, assignees, statuses, priorities
- [ ] Shows "N task(s) planned"
- [ ] Directives should influence the plan (TypeScript, React, Tailwind, tests)

### Test 3.2 — Check the plan status

- [ ] Run:
  ```bash
  powerplay status
  ```

**Expected:**

- [ ] Shows team name with all agents
- [ ] Shows task table with all planned tasks, including truncated task IDs
- [ ] Task numbers (#1, #2, ...) match the same tasks as in the plan output
- [ ] All tasks should be in `pending` or `planned` status
- [ ] Tasks should be assigned to appropriate agents (architect gets architecture, frontend gets UI, tester gets tests)

### Test 3.3 — View task details

- [ ] Pick a task ID from the status output (truncated ID column) and run:

  ```bash
  powerplay tasks show <taskId>
  ```

- [ ] Or use a numbered reference:

  ```bash
  powerplay tasks show #1
  ```

- [ ] **Expected:** Shows full task details — title, description, status, priority, assignee, dependencies, timestamps.

### Test 3.4 — View the overview

- [ ] Run:

  ```bash
  powerplay overview
  ```

- [ ] **Expected:** Shows todo-team with member count and task status breakdown.

---

## Phase 4: Plan Revision (Reject & Replan)

### Test 4.1 — Reject the plan with feedback and replan

- [ ] Run:
  ```bash
  powerplay reject --replan -r "Good start, but split the UI into smaller tasks: one for the task list component, one for the input form, one for the filter bar. Also add a task for setting up the project scaffolding first."
  ```

**Expected:**

- [ ] Shows tasks rejected
- [ ] Automatically triggers replanning with the feedback
- [ ] Streams the manager creating a revised plan
- [ ] Shows new task table with more granular tasks

### Test 4.2 — Verify revised plan

- [ ] Run:

  ```bash
  powerplay status
  ```

- [ ] **Expected:** New set of tasks reflecting the feedback (more granular UI tasks, project scaffolding task).

---

## Phase 5: Approval

### Test 5.1 — Approve all tasks

- [ ] Run:

  ```bash
  powerplay approve
  ```

- [ ] **Expected:** `✓ All planned tasks approved.`

### Test 5.2 — Verify approval

- [ ] Run:

  ```bash
  powerplay status
  ```

- [ ] **Expected:** All tasks now show `approved` status.

---

## Phase 6: Execution

### Test 6.1 — Dry run first

- [ ] Run:
  ```bash
  powerplay run --dry-run
  ```

**Expected:**

- [ ] Shows "DRY RUN" header
- [ ] Lists all approved tasks that would be executed
- [ ] Shows assignees and task details
- [ ] No AI calls made
- [ ] Shows "Dry run complete"

### Test 6.2 — Execute with budget

- [ ] Run:
  ```bash
  powerplay run --budget 200000
  ```

**Expected:**

- [ ] Prompts for directory trust (approve it)
- [ ] Streams execution progress
- [ ] Shows each task starting and completing with task title and agent name (e.g., `Starting: "Design Architecture" [Architect]`)
- [ ] Shows agent-to-agent messages when agents collaborate (e.g., `💬 Developer → Architect: ...`)
- [ ] Shows agent status changes (e.g., `◉ Developer is now busy`)
- [ ] Agent-to-human questions show a distinct `🤔` prompt and wait for input
- [ ] Agents create actual files (TypeScript, React components, CSS, tests)
- [ ] Shows execution summary with token usage
- [ ] Files appear in the project directory

### Test 6.3 — Monitor during execution (separate terminal)

- [ ] Open a second terminal in the same directory and run:
  ```bash
  powerplay status --watch
  ```

**Expected:**

- [ ] Live dashboard refreshing every 3 seconds
- [ ] Agent statuses change (idle → busy → idle)
- [ ] Task statuses progress (approved → in_progress → completed)
- [ ] Progress bar advances

---

## Phase 7: Mid-Execution Control

### Test 7.1 — Stop a task (if execution is still running)

- [ ] Run:

  ```bash
  powerplay stop
  ```

- [ ] **Expected:** All in-progress tasks set back to `approved` status.

### Test 7.2 — Resume execution

- [ ] Run:

  ```bash
  powerplay run
  ```

- [ ] **Expected:** Picks up where it left off, executing remaining approved tasks.

---

## Phase 8: Post-Execution Review

### Test 8.1 — Check final status

- [ ] Run:
  ```bash
  powerplay status
  ```

**Expected:**

- [ ] All tasks show `completed` status
- [ ] All agents show `idle`
- [ ] Progress bar at 100%

### Test 8.2 — View execution history

- [ ] Run:

  ```bash
  powerplay history
  ```

- [ ] **Expected:** Shows completed tasks with timestamps, sorted most recent first.

### Test 8.3 — View agent performance

- [ ] Run:

  ```bash
  powerplay agents stats
  ```

- [ ] **Expected:** Shows per-agent task completion counts (e.g., "Frontend Dev: 3 completed, 0 failed").

### Test 8.4 — Verify created files

- [ ] Run:

  ```bash
  ls -la
  # or on Windows:
  dir
  ```

- [ ] **Expected:** Project files created by agents — package.json, tsconfig.json, React components, CSS files, test files, etc.

---

## Phase 9: Communication

### Test 9.1 — Chat with the manager

- [ ] Run:

  ```bash
  powerplay chat
  ```

- [ ] Type: `Summarize what the team accomplished and any issues encountered.`

**Expected:**

- [ ] Manager provides a summary of completed work
- [ ] References specific tasks and agents
- [ ] Mentions any challenges or decisions made

- [ ] Type `/status` to see current status within chat.
- [ ] Type `/exit` to end.

### Test 9.2 — Chat with a specific agent

- [ ] Run:

  ```bash
  powerplay chat "Frontend Dev"
  ```

- [ ] Type: `What components did you create and how are they structured?`

- [ ] **Expected:** Frontend Dev explains the component architecture.
- [ ] Type `/exit` to end.

---

## Phase 10: Multi-Team Workflow

### Test 10.1 — Create a second team

- [ ] Run:

  ```bash
  powerplay team create --name design-review --preset design-team
  ```

- [ ] **Verify:** `powerplay team list` shows both teams.

### Test 10.2 — Cross-team overview

- [ ] Run:

  ```bash
  powerplay overview
  ```

- [ ] **Expected:** Shows both `todo-team` and `design-review` with their respective stats. Active team indicator on `todo-team`.

### Test 10.3 — Cross-team chat

- [ ] Run:

  ```bash
  powerplay chat --team design-review
  ```

- [ ] Type: `Review the to-do app design and suggest improvements.`

- [ ] **Expected:** Design team's manager responds with design feedback.
- [ ] Type `/exit` to end.

---

## Phase 11: Incremental Planning

### Test 11.1 — Add more features to existing project

- [ ] Run:
  ```bash
  powerplay plan "Add dark mode toggle and drag-and-drop task reordering to the to-do app"
  ```

**Expected:**

- [ ] New tasks are created IN ADDITION to existing completed tasks
- [ ] Manager considers existing work when planning
- [ ] New tasks assigned to appropriate agents

### Test 11.2 — Fresh plan (start over)

- [ ] Run:
  ```bash
  powerplay plan --fresh "Build a completely new feature: task categories with color coding"
  ```

**Expected:**

- [ ] Previous tasks are cleared for this team
- [ ] Fresh set of tasks created
- [ ] Only new tasks visible in `powerplay status`

---

## Phase 12: Cleanup

### Test 12.1 — Team management

- [ ] Run:

  ```bash
  powerplay team edit todo-team --add-role devops
  ```

- [ ] **Expected:** DevOps agent added to the team.

- [ ] Run:

  ```bash
  powerplay team show todo-team
  ```

- [ ] **Expected:** Shows 10 agents (original 9 + DevOps).

### Test 12.2 — Export team for backup

- [ ] Run:

  ```bash
  powerplay team export todo-team todo-team-backup.json
  ```

- [ ] **Expected:** Team configuration saved to JSON file.

### Test 12.3 — Full reset

- [ ] Run:
  ```bash
  powerplay reset
  ```

**Expected:**

- [ ] First prompt: "Are you sure?" → type `yes`
- [ ] Second prompt: "Type RESET" → type `RESET`
- [ ] All data wiped
- [ ] `powerplay team list` shows empty
- [ ] `powerplay status` shows no team configured

---

## Phase 13: Agent Collaboration & Awareness

> **Prerequisite:** Team with 3+ agents already set up (e.g., fullstack preset from Phase 1).

### Test 13.1 — Live collaboration tests (automated)

- [ ] Run:
  ```bash
  POWERPLAY_LIVE_TESTS=true POWERPLAY_LIVE_VERBOSE=true pnpm --filter @powerplay/core vitest run tests/live/collaboration-live.test.ts
  ```

**Expected:**

- [ ] `facilitateDiscussion` test: Two agents respond to the same question with substantive answers
- [ ] Scratchpad test: Write/read/append works across agents (deterministic, no AI)
- [ ] Unblock notification test: Completing a blocking task sends notification to dependent agent
- [ ] Message injection test: Pre-seeded message is consumed and marked as read after task execution
- [ ] Communication tools test: Agent task completes with communication tools available

### Test 13.2 — Foreground execution with collaboration

- [ ] Run:
  ```bash
  powerplay plan "Build a REST API. The architect should design the schema first, then the developer implements the endpoints based on the design."
  powerplay approve
  powerplay run --foreground --verbose
  ```

**Expected:**

- [ ] Task prompts show `📨 Pending messages from your team:` when unread messages exist
- [ ] Task prompts show `⚠️ Team members waiting on YOUR current task:` when dependencies exist
- [ ] After a blocking task completes, dependent agents receive unblock notifications
- [ ] Agents have access to `send_message`, `check_messages`, `list_team`, and `scratchpad_*` tools
- [ ] Agent-to-agent messages are visible in the output as `💬 AgentName → AgentName: message`
- [ ] Agent status changes are visible (e.g., `◑ Architect is now waiting-on-agent (waiting on: Developer)`)
- [ ] Agent-to-human questions (🤔) are clearly distinct from agent-to-agent messages (💬)

### Test 13.3 — Inter-agent communication via chat

- [ ] Run:
  ```bash
  powerplay chat
  ```
- [ ] Type: `Ask the architect and developer what testing strategy we should use for the API`

**Expected:**

- [ ] Manager queries both agents (uses `facilitate_discussion` pattern internally)
- [ ] Response includes perspectives from multiple agents

---

## Phase 14: Agent-to-Human Clarification

> **Prerequisite:** Team with 2+ agents already set up, plan approved.

### Test 14.1 — Configure question limits

- [ ] Run:

  ```bash
  powerplay config set max-questions-per-task 5
  powerplay config set question-timeout 120
  ```

- [ ] **Verify:** `powerplay config get max-questions-per-task` returns `5`.
- [ ] **Verify:** `powerplay config get question-timeout` returns `120`.

### Test 14.2 — Foreground execution with agent questions

- [ ] Run:
  ```bash
  powerplay directive add "When requirements are unclear, use the ask_user tool to ask the VP for clarification instead of guessing."
  powerplay plan "Build a user authentication system — keep it simple but ask me about any ambiguous requirements"
  powerplay approve
  powerplay run --foreground
  ```

**Expected:**

- [ ] During execution, agents may call `ask_user` — the CLI shows a prompt like:
  ```
  🤔 Developer (Developer) asks:
     Should I use JWT tokens or session-based auth?
     Context: The requirements don't specify an authentication strategy.
     Options:
       [1] JWT tokens
       [2] Session-based
       [3] Custom answer
       [s] Skip (agent proceeds with best judgment)
     > Your answer:
  ```
- [ ] Type an answer (or a number to pick an option, or `s` to skip)
- [ ] Agent continues with your answer incorporated
- [ ] If skipped, agent proceeds and notes the assumption it made

### Test 14.3 — Verify questions in status

- [ ] While execution is running (or after), run in a second terminal:
  ```bash
  powerplay status
  ```

**Expected:**

- [ ] If there are pending questions, a "Pending Questions" section appears:
  ```
  Pending Questions (1)
    🤔 Developer: Should I use JWT tokens or session-based auth?
       ID: abc123  |  Task: def456  |  2m ago
    Run "powerplay answer" to respond.
  ```

### Test 14.4 — Background question answering

- [ ] Start execution in background mode:

  ```bash
  powerplay run
  ```

- [ ] Wait a moment, then check for pending questions:
  ```bash
  powerplay answer
  ```

**Expected:**

- [ ] Lists all pending questions from agents with agent name, question text, context, and options
- [ ] Prompts you to answer each one interactively
- [ ] After answering, shows `✓ Answered: "<your response>"`

### Test 14.5 — Direct question answering by ID

- [ ] Check for a pending question ID:

  ```bash
  powerplay status
  ```

- [ ] Answer directly:

  ```bash
  powerplay answer <questionId> "Use JWT tokens with refresh rotation"
  ```

- [ ] **Expected:** `✓ Answered question from Developer: "Use JWT tokens with refresh rotation"`

### Test 14.6 — Filter questions by team

- [ ] Run:

  ```bash
  powerplay answer --team todo-team
  ```

- [ ] **Expected:** Shows only pending questions from the `todo-team` (or "No pending questions" if none).

### Test 14.7 — Question rate limiting

- [ ] Set a low limit:

  ```bash
  powerplay config set max-questions-per-task 1
  ```

- [ ] Run a task that triggers multiple questions.

**Expected:**

- [ ] Agent gets one question answered
- [ ] Second `ask_user` call returns a rate-limit message ("Question limit (1) reached")
- [ ] Agent proceeds with best judgment after the limit

### Test 14.8 — Question timeout (foreground)

- [ ] Set a short timeout:

  ```bash
  powerplay config set question-timeout 10
  ```

- [ ] Run:

  ```bash
  powerplay run --foreground
  ```

- [ ] When an agent question appears, **wait without answering** for 10+ seconds.

**Expected:**

- [ ] CLI shows timeout warning: `Question ... timed out — agent proceeding with best judgment`
- [ ] Agent continues execution with an assumption noted

---

## Test Results Checklist

| #    | Test                    | Result | Notes |
| ---- | ----------------------- | ------ | ----- |
| 1.1  | Init wizard             | ☐      |       |
| 1.2  | Team create (fullstack) | ☐      |       |
| 1.3  | Team use                | ☐      |       |
| 1.4  | Init project            | ☐      |       |
| 2.1  | Add directives          | ☐      |       |
| 2.2  | List directives         | ☐      |       |
| 3.1  | Plan (interactive)      | ☐      |       |
| 3.2  | Status check            | ☐      |       |
| 3.3  | Task detail view        | ☐      |       |
| 3.4  | Overview                | ☐      |       |
| 4.1  | Reject with replan      | ☐      |       |
| 4.2  | Verify revised plan     | ☐      |       |
| 5.1  | Approve all             | ☐      |       |
| 5.2  | Verify approval         | ☐      |       |
| 6.1  | Dry run                 | ☐      |       |
| 6.2  | Execute with budget     | ☐      |       |
| 6.3  | Live monitoring         | ☐      |       |
| 7.1  | Stop execution          | ☐      |       |
| 7.2  | Resume execution        | ☐      |       |
| 8.1  | Final status            | ☐      |       |
| 8.2  | History                 | ☐      |       |
| 8.3  | Agent stats             | ☐      |       |
| 8.4  | Verify files            | ☐      |       |
| 9.1  | Chat with manager       | ☐      |       |
| 9.2  | Chat with agent         | ☐      |       |
| 10.1 | Create second team      | ☐      |       |
| 10.2 | Cross-team overview     | ☐      |       |
| 10.3 | Cross-team chat         | ☐      |       |
| 11.1 | Incremental plan        | ☐      |       |
| 11.2 | Fresh plan              | ☐      |       |
| 12.1 | Team edit               | ☐      |       |
| 12.2 | Team export             | ☐      |       |
| 12.3 | Full reset              | ☐      |       |
| 13.1 | Live collaboration      | ☐      |       |
| 13.2 | Foreground collab       | ☐      |       |
| 13.3 | Inter-agent chat        | ☐      |       |
| 14.1 | Config question limits  | ☐      |       |
| 14.2 | Foreground questions    | ☐      |       |
| 14.3 | Questions in status     | ☐      |       |
| 14.4 | Background answering    | ☐      |       |
| 14.5 | Direct answer by ID     | ☐      |       |
| 14.6 | Filter by team          | ☐      |       |
| 14.7 | Rate limiting           | ☐      |       |
| 14.8 | Question timeout        | ☐      |       |
