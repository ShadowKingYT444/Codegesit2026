// UI smoke test: render the whole app on the dev fixture backend and click through every screen.
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import App from '../src/App.jsx';

const T = { timeout: 5000 };
beforeEach(() => {
  cleanup();
  window.history.replaceState({}, '', '/');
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
    expect(screen.getByRole('heading', { name: 'Knowledge base' })).toBeTruthy();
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
    await screen.findByRole('button', { name: '← Results' }, T);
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
    expect(await screen.findByRole('button', { name: '← Results' }, T)).toBeTruthy();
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

  it('edits settings', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }, T));
    const turn = await screen.findByLabelText(/Turn limit/, {}, T);
    fireEvent.change(turn, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Saved.', {}, T)).toBeTruthy();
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
