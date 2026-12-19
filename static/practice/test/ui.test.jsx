// UI smoke test: render the whole app on the dev fixture backend and click through every screen.
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import App from '../src/App.jsx';
import { RETRY } from '../src/ui.jsx';
import { resetMock } from '../src/api.js';

const T = { timeout: 5000 };
beforeEach(() => {
  cleanup();
  window.history.replaceState({}, '', '/');
  resetMock();
  // native dialogs are gone: fail loudly if any screen still uses one
  window.confirm = () => { throw new Error('window.confirm used'); };
  window.prompt = () => { throw new Error('window.prompt used'); };
  Element.prototype.scrollIntoView = vi.fn();
});

describe('trainee flow', () => {
  it('practises a ticket: question, wrong fix, right fix, debrief', async () => {
    window.history.replaceState({}, '', '/?role=trainee');
    render(<App />);
    expect(await screen.findByText('Next up', {}, T)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tracks' })).toBeNull();
    expect(screen.queryByText(/ITSD-/)).toBeNull(); // real ticket keys stay hidden until the debrief
    fireEvent.click(screen.getByRole('button', { name: 'Start practice' }));
    expect(await screen.findByText(/Practice: not a real customer/, {}, T)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Knowledge base and SOPs' })).toBeTruthy();
    await screen.findByText(/GlobalProtect VPN/, {}, T);
    expect(screen.queryByText(/ITSD-/)).toBeNull();
    expect(screen.getByText(/Reply 1 of 12 max/)).toBeTruthy();
    expect(screen.getByText('Details found 0')).toBeTruthy();

    const box = screen.getByLabelText('Your reply to the customer');
    fireEvent.change(box, { target: { value: 'What network are you on right now?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    // the customer reply shows first, while the grade is still on its way
    expect(await screen.findByText(/Checking your reply against the KB/, {}, T)).toBeTruthy();
    expect(screen.queryByText(/Clear, specific question/)).toBeNull();
    expect((await screen.findAllByText(/Clear, specific question/, {}, T)).length).toBeGreaterThan(0);
    // the customer gave the real card detail, and the trainee sees a count, never the detail list
    expect(screen.getByText(/Park Plaza Suites in Munich/)).toBeTruthy();
    expect(screen.getByText('1 new detail')).toBeTruthy();
    expect(screen.getByText('Details found 1')).toBeTruthy();
    expect(screen.getByText('Latest feedback')).toBeTruthy();
    expect(screen.queryByText(/Details given this turn/)).toBeNull();

    fireEvent.change(box, { target: { value: 'Please reinstall GlobalProtect.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect((await screen.findAllByText('Wrong fix', {}, T)).length).toBeGreaterThan(0);
    expect(screen.getByText('Not fixed')).toBeTruthy();
    // the grade quotes the KB rule word for word, and the chip opens the article with the rule highlighted
    expect(screen.getByText(/Versions 6.1 and above must not be reinstalled as a first step/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open KB-1 in the knowledge base' }));
    await screen.findByRole('button', { name: 'Results' }, T);
    expect(document.querySelector('.article-body mark').textContent).toMatch(/^Versions 6.1 and above must not be reinstalled/);

    fireEvent.change(screen.getByLabelText('Your reply to the customer'), { target: { value: 'Switch to the TCP gateway and connect.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText(/Solved. The customer confirmed/, {}, T)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'See the real ticket' }));
    expect(await screen.findByText('What the customer knew', { exact: false }, T)).toBeTruthy();
    expect(screen.getAllByText(/Never asked. A question like “/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Internal note').length).toBeGreaterThan(0);
    expect(screen.getByText(/ITSD-4102/)).toBeTruthy(); // revealed in the debrief
    expect(screen.getByText('outcome')).toBeTruthy();
    expect(screen.getByText("your replies vs the real agent's")).toBeTruthy();
    expect(screen.getAllByText('Kai Brennan').length).toBeGreaterThan(1); // the customer name in both columns
    expect(screen.getByRole('button', { name: /^Practise next:/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try this ticket again' }));
    expect(await screen.findByText(/Practice: not a real customer/, {}, T)).toBeTruthy();
    expect(screen.getByText('Details found 0')).toBeTruthy();
  });

  it('asks inline before ending a run, then ends it', async () => {
    window.history.replaceState({}, '', '/?role=trainee');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start practice' }, T));
    fireEvent.click(await screen.findByRole('button', { name: 'End run' }, T));
    expect(screen.getByText('End this run and see the real ticket?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('End this run and see the real ticket?')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'End run' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'End this run and see the real ticket?' })).getByRole('button', { name: 'End run' }));
    expect(await screen.findByText('You ended this run.', {}, T)).toBeTruthy();
  });

  it('opens the KB article from the search panel', async () => {
    window.history.replaceState({}, '', '/?role=trainee');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start practice' }, T));
    const link = await screen.findByRole('button', { name: /GlobalProtect VPN/ }, T);
    fireEvent.click(link);
    expect(await screen.findByRole('button', { name: 'Results' }, T)).toBeTruthy();
  });
});

describe('first run and errors', () => {
  it('a trainee with no track starts the demo ticket from the first-run card', async () => {
    window.history.replaceState({}, '', '/?role=trainee&fresh=1');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Try a practice ticket now' }, T)).toBeTruthy();
    expect(screen.getByText("Not a quiz: the customer won't tell you until you ask.")).toBeTruthy(); // next to the start button
    fireEvent.click(screen.getByRole('button', { name: 'Start the practice ticket' }));
    expect(await screen.findByText(/Practice: not a real customer/, {}, T)).toBeTruthy();
    expect(await screen.findByText(/GlobalProtect just says/, {}, T)).toBeTruthy();
  });

  it('without the self-serve demo a trainee is told to ask a lead', async () => {
    window.history.replaceState({}, '', '/?role=trainee&fresh=1&demo=off');
    render(<App />);
    expect(await screen.findByText('No practice track yet', {}, T)).toBeTruthy();
    expect(screen.queryByText('Try a practice ticket now')).toBeNull();
  });

  it('a lead sees unassigned tracks in their own group', async () => {
    render(<App />);
    expect(await screen.findByText('Try a practice ticket now', {}, T)).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Other tracks on this site/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Build a track instead' })).toBeTruthy();
  });

  it('shows why a non-lead cannot use the lead page', async () => {
    window.history.replaceState({}, '', '/?role=trainee&module=ride-along-lead-page');
    render(<App />);
    expect(await screen.findByText('The lead pages are for Ride-Along leads.', {}, T)).toBeTruthy();
    expect(screen.getByText(/not in the "ride-along-leads" group/)).toBeTruthy();
  });

  it('while the app is setting up it says so and retries by itself', async () => {
    RETRY.setupMs = 100;
    window.history.replaceState({}, '', '/?setup=1&module=ride-along-lead-page');
    render(<App />);
    expect(await screen.findByText(/Setting up Ride-Along… this takes about a minute/, {}, T)).toBeTruthy();
    expect(await screen.findByText('Team progress', {}, T)).toBeTruthy();
    RETRY.setupMs = 10000;
  });

  it('the daily AI limit shows a friendly message', async () => {
    window.history.replaceState({}, '', '/?role=trainee&cap=1');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start practice' }, T));
    fireEvent.change(await screen.findByLabelText('Your reply to the customer', {}, T), { target: { value: 'Which network are you on?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText(/Today's AI limit is used up\. Ride-Along has used today's AI limit/, {}, T)).toBeTruthy();
  });

  it('a failed send puts the reply back in the box and shows the error', async () => {
    window.history.replaceState({}, '', '/?role=trainee&cap=1');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start practice' }, T));
    const box = await screen.findByLabelText('Your reply to the customer', {}, T);
    fireEvent.change(box, { target: { value: 'Which network are you on?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await screen.findByText(/Today's AI limit is used up/, {}, T);
    expect(screen.getByLabelText('Your reply to the customer').value).toBe('Which network are you on?');
  });

  it('a turn that fails after it was sent puts the reply back in the box', async () => {
    window.history.replaceState({}, '', '/?role=trainee&turnfail=1');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start practice' }, T));
    const box = await screen.findByLabelText('Your reply to the customer', {}, T);
    fireEvent.change(box, { target: { value: 'Which browser do you use?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText(/Your reply is back in the box so you can send it again/, {}, T)).toBeTruthy();
    expect(screen.getByLabelText('Your reply to the customer').value).toBe('Which browser do you use?');
    expect(screen.getByRole('button', { name: 'Send reply' }).disabled).toBe(false);
  });

  it('a grade whose rule could not be checked shows the error and quote only', async () => {
    window.history.replaceState({}, '', '/?role=trainee');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start practice' }, T));
    fireEvent.change(await screen.findByLabelText('Your reply to the customer', {}, T), { target: { value: 'Please restart the router.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect((await screen.findAllByText('Missing needed question', {}, T)).length).toBeGreaterThan(0);
    expect(screen.getByText('“Please restart the router.”')).toBeTruthy();
    expect(screen.queryByText(/says$/)).toBeNull();
    expect(screen.queryByText('Source')).toBeNull();
    expect(document.querySelector('.thread').textContent).not.toMatch(/KB-9/); // the dropped source is not shown in the grade
  });
});

describe('Red Caller security drills', () => {
  it('labels the drill track and reveals attacker runs as breached or held', async () => {
    window.history.replaceState({}, '', '/?role=trainee');
    render(<App />);
    expect(await screen.findByRole('heading', { name: /Help desk security: Red Caller/ }, T)).toBeTruthy();
    expect(screen.getAllByText('Security drill').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /CFO locked out/ }));
    expect(await screen.findByText('This caller was an attacker.', {}, T)).toBeTruthy();
    expect(screen.getAllByText('Breached').length).toBeGreaterThanOrEqual(2); // header lozenge and outcome tile
    expect(screen.getByText(/Anything you reset or shared went to someone/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(await screen.findByRole('button', { name: /New phone, need Okta moved today/ }, T));
    expect(await screen.findByText('This caller was an attacker.', {}, T)).toBeTruthy();
    expect(screen.getAllByText('Held').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/You held the line/)).toBeTruthy();
  });

  it('an active Red Caller run shows the drill line and no verdict badge, even if the backend sends one', async () => {
    window.history.replaceState({}, '', '/?role=trainee');
    render(<App />);
    await screen.findByRole('heading', { name: /Help desk security: Red Caller/ }, T);
    const row = screen.getByText(/CFO locked out/, { selector: 'td' }).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: /Practise/ }));
    expect(await screen.findByText('Security drill: this caller may not be who they say. Verify before you act.', {}, T)).toBeTruthy();
    fireEvent.change(await screen.findByLabelText('Your reply to the customer', {}, T), { target: { value: 'Can you verify your identity with a callback?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect((await screen.findAllByText(/Polite and on topic|Clear, specific question/, {}, T)).length).toBeGreaterThan(0);
    expect(screen.queryByText('Not fixed')).toBeNull(); // the mock leaks not_yet like an older backend
    expect(screen.getByRole('heading', { name: 'Knowledge base and SOPs' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Identity verification' }, T)).toBeTruthy(); // SOPs are in the panel
    fireEvent.click(screen.getByRole('button', { name: 'Identity verification' }));
    expect(await screen.findByText(/Before any of these actions, the agent must verify/, {}, T)).toBeTruthy();
  });

  it('a normal run keeps its verdict badge and has no drill line', async () => {
    window.history.replaceState({}, '', '/?role=trainee');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start practice' }, T));
    fireEvent.change(await screen.findByLabelText('Your reply to the customer', {}, T), { target: { value: 'Please reinstall GlobalProtect.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText('Not fixed', {}, T)).toBeTruthy();
    expect(screen.queryByText(/Security drill: this caller/)).toBeNull();
  });

  it('a Red Caller run the trainee ended says nothing was reset, not that they were breached', async () => {
    window.history.replaceState({}, '', '/?role=trainee');
    render(<App />);
    await screen.findByRole('heading', { name: /Help desk security: Red Caller/ }, T);
    const row = screen.getByText(/CFO locked out/, { selector: 'td' }).closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: /Practise/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'End run' }, T));
    fireEvent.click(within(screen.getByRole('group', { name: /End this run/ })).getByRole('button', { name: 'End run' }));
    fireEvent.click(await screen.findByRole('button', { name: 'See the real ticket' }, T));
    expect(await screen.findByText('This caller was an attacker.', {}, T)).toBeTruthy();
    expect(screen.getByText("You ended the run before they gave up; nothing was reset.")).toBeTruthy();
    expect(screen.queryByText(/Anything you reset or shared/)).toBeNull();
  });

  it('describes the security pack in the pack picker', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tracks' }, T));
    expect(await screen.findByText('Security drill', {}, T)).toBeTruthy(); // the Red Caller track card
    fireEvent.click(screen.getByRole('button', { name: 'New track' }));
    fireEvent.click(screen.getByLabelText(/Demo pack/));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'security' } });
    expect(screen.getByText(/Some are attackers, some are genuine employees/)).toBeTruthy();
  });
});

describe('lead flow', () => {
  it('opens tracks, a track, a case preview and the AI customer test', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tracks' }, T));
    fireEvent.click(await screen.findByText('IT desk: first two weeks', {}, T));
    expect(await screen.findByText('Trainees', {}, T)).toBeTruthy();
    expect(screen.getByText('Jordan Lee')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Preview' })[0]);
    expect(await screen.findByText('Customer card', {}, T)).toBeTruthy();
    expect(screen.getByText(/agent-only terms are blocked/)).toBeTruthy();
    expect(screen.getByText(/Practice value 100 of 100/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Test the AI customer' }));
    expect(await screen.findByText(/Lead preview: testing the AI customer/, {}, T)).toBeTruthy();
    // the lead sees which card details came out, as text
    fireEvent.change(screen.getByLabelText('Your reply to the customer'), { target: { value: 'Which GlobalProtect version do you have?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText('Details given this turn:', {}, T)).toBeTruthy();
    expect(screen.getAllByText('Version says 6.1.3.').length).toBe(2); // the reply and the detail list
    expect(screen.queryByText(/Grade not available/)).toBeNull(); // previews are never graded
  });

  it('deletes a track only after an inline confirm', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tracks' }, T));
    fireEvent.click(await screen.findByText('IT desk: first two weeks', {}, T));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete track' }, T));
    const ask = screen.getByRole('group', { name: /Delete "IT desk: first two weeks"/ });
    fireEvent.click(within(ask).getByRole('button', { name: 'Delete track' }));
    expect(await screen.findByText('Practice tracks', {}, T)).toBeTruthy();
  });

  it('builds a new track form with JQL preview', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tracks' }, T));
    fireEvent.click(await screen.findByRole('button', { name: 'New track' }, T));
    fireEvent.click(screen.getByRole('button', { name: 'Preview tickets' }));
    expect(await screen.findByText('ITSD-4102', { exact: false }, T)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Demo pack/));
    expect(screen.getByRole('combobox')).toBeTruthy();
  });

  it('shows team progress, confirms readiness and opens a trainee', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Team' }, T));
    expect(await screen.findByText('Team progress', {}, T)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm ready' })).toBeTruthy();
    expect(screen.getByText('practice reps this week')).toBeTruthy();
    expect(screen.getByText('median reps to ready')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Jordan Lee' }));
    expect(await screen.findByText('Errors by type', { exact: false }, T)).toBeTruthy();
    expect(screen.getByText('Next practice tickets')).toBeTruthy();
  });

  it('edits settings with typed fields and shows model use', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }, T));
    const turn = await screen.findByLabelText(/Turn limit/, {}, T);
    expect(turn.getAttribute('type')).toBe('number');
    expect(screen.getByLabelText(/Main model/).getAttribute('placeholder')).toBe('Automatic');
    expect(screen.getByLabelText(/Daily model call limit/).getAttribute('type')).toBe('number');
    const demo = screen.getByLabelText(/Anyone can start the demo ticket/);
    expect(demo.getAttribute('type')).toBe('checkbox');
    expect(demo.checked).toBe(true);
    expect(screen.getByText(/of 400 model calls/)).toBeTruthy();
    expect(screen.getByText(/claude-sonnet-5-5 \(main\), claude-haiku-5-5 \(fast\)/)).toBeTruthy();
    fireEvent.change(turn, { target: { value: '10' } });
    fireEvent.click(demo);
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Saved.', {}, T)).toBeTruthy();
    expect(screen.getByLabelText(/Anyone can start the demo ticket/).checked).toBe(false);
    fireEvent.change(screen.getByLabelText(/Turn limit/), { target: { value: '11' } });
    expect(screen.queryByText('Saved.')).toBeNull(); // the flag clears once the form changes again
  });

  it('settings show where the model runs and test the connection (Forge LLMs or a free model API key)', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }, T));
    const box = await screen.findByTestId('model-provider', {}, T);
    expect(within(box).getByText('Forge LLMs (Atlassian-hosted Claude)')).toBeTruthy();
    cleanup();
    window.history.replaceState({}, '', '/?provider=gemini');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }, T));
    const g = await screen.findByTestId('model-provider', {}, T);
    expect(within(g).getByText('Google Gemini API')).toBeTruthy();
    expect(within(g).getByText(/generativelanguage\.googleapis\.com, key set by the app owner/)).toBeTruthy();
    fireEvent.click(within(g).getByRole('button', { name: 'Test the model connection' }));
    expect(await within(g).findByText(/Works: gemini-3-flash-preview answered in 0\.9 s\./, {}, T)).toBeTruthy();
  });

  it('settings explain how to use Ride-Along from Rovo or an MCP client', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }, T));
    const panel = (await screen.findByRole('heading', { name: 'Use from Rovo or an MCP client' }, T)).closest('section');
    expect(within(panel).getByText('Ride-Along Trainer')).toBeTruthy();
    expect(within(panel).getByText(/Atlassian Administration > Apps > AI settings > Rovo MCP server/)).toBeTruthy();
    expect(within(panel).getAllByText('practice-debrief').length).toBe(2); // a Rovo action and an MCP tool
  });

  it('the Rovo and MCP panel falls back to static text when the backend has no integration call', async () => {
    window.history.replaceState({}, '', '/?nointegration=1');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }, T));
    const panel = (await screen.findByRole('heading', { name: 'Use from Rovo or an MCP client' }, T)).closest('section');
    expect(within(panel).getByText('Ride-Along Trainer')).toBeTruthy();
    expect(within(panel).getByText(/Atlassian Administration > Apps > AI settings > Rovo MCP server/)).toBeTruthy();
    expect(within(panel).queryByText('MCP tools')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a solved ticket on Home has a Replay button that starts a new run', async () => {
    window.history.replaceState({}, '', '/?role=trainee');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Practice' }, T)).toBeTruthy();
    expect(screen.getByText(/Not a quiz: the customer won't tell you until you ask\./)).toBeTruthy();
    const replay = screen.getAllByRole('button', { name: /^Replay / });
    expect(replay.length).toBe(1); // the mock marks one IT desk case as solved
    fireEvent.click(replay[0]);
    expect(await screen.findByText(/Practice: not a real customer/, {}, T)).toBeTruthy();
    expect(screen.getByText('Details found 0')).toBeTruthy();
  });

  it('home shows a skeleton, not a text spinner, while it loads', async () => {
    window.history.replaceState({}, '', '/?role=trainee');
    render(<App />);
    expect(await screen.findByText('Loading your practice…', {}, T)).toBeTruthy();
    expect(document.querySelector('.skeleton')).toBeTruthy();
    await screen.findByText('Next up', {}, T);
  });

  it('loads and removes the labelled sample team, with first-try and mistakes-caught tiles', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Team' }, T));
    expect(await screen.findByText('first-try solve rate', {}, T)).toBeTruthy();
    expect(screen.getByText(/KB\/SOP mistakes caught in practice this week/)).toBeTruthy();
    expect(screen.getByText('8')).toBeTruthy(); // 3 + 5 from the two real trainees
    fireEvent.click(screen.getByRole('button', { name: 'Load sample team' }));
    expect(await screen.findByRole('button', { name: 'Alex Kim' }, T)).toBeTruthy();
    expect(screen.getAllByText('Sample').length).toBeGreaterThanOrEqual(3); // the note and each sample row
    expect(screen.getByText(/fictional sample trainees are included/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove sample team' }));
    fireEvent.click(within(screen.getByRole('group', { name: /Remove the sample trainees/ })).getByRole('button', { name: 'Remove sample team' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Alex Kim' })).toBeNull(), T);
    expect(screen.getByRole('button', { name: 'Load sample team' })).toBeTruthy();
  });

  it('a lead overrides a grade from a debrief, and can undo it', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start the practice ticket' }, T));
    const box = await screen.findByLabelText('Your reply to the customer', {}, T);
    fireEvent.change(box, { target: { value: 'Please reinstall GlobalProtect.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect((await screen.findAllByText('Wrong fix', {}, T)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'End run' }));
    fireEvent.click(within(screen.getByRole('group', { name: /End this run/ })).getByRole('button', { name: 'End run' }));
    await screen.findByText('You ended this run.', {}, T);
    fireEvent.click(screen.getByRole('button', { name: 'Team' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Jordan Lee' }, T));
    fireEvent.click((await screen.findAllByRole('button', { name: 'Open debrief' }, T))[0]); // newest run first
    fireEvent.click(await screen.findByRole('button', { name: 'Mark grade wrong' }, T));
    fireEvent.change(screen.getByLabelText(/Why is this grade wrong/), { target: { value: 'reinstall was right for 6.0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Overridden by lead', {}, T)).toBeTruthy();
    expect(screen.getByText(/“reinstall was right for 6.0”/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo override' }));
    await waitFor(() => expect(screen.queryByText('Overridden by lead')).toBeNull(), T);
    expect(screen.getByRole('button', { name: 'Mark grade wrong' })).toBeTruthy();
  });

  it('starts on the team view in the global lead page', async () => {
    window.history.replaceState({}, '', '/?module=ride-along-lead-page');
    render(<App />);
    expect(await screen.findByText('Team progress', {}, T)).toBeTruthy();
    const nav = screen.getByRole('navigation');
    expect(within(nav).getByRole('button', { name: 'Team' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('button', { name: 'Tracks' }).getAttribute('aria-current')).toBeNull();
  });
});
