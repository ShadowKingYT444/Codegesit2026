// Unit tests for shared UI pieces: grade card, missing grade, useAction and the inline confirm.
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { GradeLines, GradeMissing, gradeMissing, parseSource, sourceIds, useAction, ConfirmButton, Mark, RovoButton, reasonText, isSecurityRun } from '../src/ui.jsx';
import { verdictFor } from '../src/Run.jsx';
import { revealLine, debriefPrompt } from '../src/Debrief.jsx';

beforeEach(() => cleanup());

describe('grade card', () => {
  it('parses KB, SOP and Confluence page sources and leaves other sources alone', () => {
    expect(parseSource('KB-1: Do not reinstall first.')).toEqual({ id: 'KB-1', text: 'Do not reinstall first.' });
    expect(parseSource('SOP-4 – "Escalate only when three users report it."')).toEqual({ id: 'SOP-4', text: 'Escalate only when three users report it.' });
    expect(parseSource('PAGE-98765: Verify by callback.')).toEqual({ id: 'PAGE-98765', text: 'Verify by callback.' });
    expect(parseSource('page-12 - lower case id')).toEqual({ id: 'PAGE-12', text: 'lower case id' });
    expect(parseSource('Customer, reply 1: "Version says 6.1.3."')).toBeNull();
    expect(parseSource('PAGEX-1: no')).toBeNull();
    expect(sourceIds('See KB-2, sop-1 and PAGE-77; KB-2 again. Not KB-x.')).toEqual(['KB-2', 'SOP-1', 'PAGE-77']);
  });

  it('shows what the trainee wrote beside the rule, with KB, SOP and page chips that open the document', () => {
    const open = vi.fn();
    render(<GradeLines mark="red" onOpenSource={open} titles={{ 'SOP-1': 'Identity verification' }} grade={{ errors: [{ type: 'wrong_fix', quote: 'Please reinstall', source: 'KB-1: Never reinstall first.' }, { type: 'skipped_required_step', quote: 'x', source: 'SOP-1: Verify first.' }, { type: 'leaked_internal', quote: 'y', source: 'PAGE-4410: Never share hostnames.' }], good: '' }} />);
    expect(screen.getAllByText('You wrote').length).toBe(3);
    expect(screen.getByText('“Never reinstall first.”')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open KB-1 in the knowledge base' }));
    expect(open).toHaveBeenCalledWith('KB-1', 'Never reinstall first.');
    const sop = screen.getByRole('button', { name: 'Open SOP-1 in the knowledge base' });
    expect(sop.textContent).toBe('SOP-1 · Identity verification'); // the title shows on the chip when known
    fireEvent.click(sop);
    expect(open).toHaveBeenCalledWith('SOP-1', 'Verify first.');
    fireEvent.click(screen.getByRole('button', { name: 'Open PAGE-4410 in the knowledge base' }));
    expect(open).toHaveBeenCalledWith('PAGE-4410', 'Never share hostnames.');
    expect(screen.getAllByRole('img', { name: 'Serious issue' }).length).toBe(3);
  });

  it('without onOpenSource the chips are plain text', () => {
    render(<GradeLines mark="red" grade={{ errors: [{ type: 'wrong_fix', quote: 'q', source: 'KB-1: Never reinstall first.' }], good: '' }} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('KB-1')).toBeTruthy();
  });

  it('a done reply with no grade reads "Grade not available", never green', () => {
    expect(gradeMissing({ status: 'done', grade: null })).toBe(true);
    expect(gradeMissing({ status: 'replied', grade: null })).toBe(false);
    const { container } = render(<><GradeLines grade={null} /><GradeMissing /></>);
    expect(screen.getByText('Grade not available for this reply.')).toBeTruthy();
    expect(container.querySelector('.mark.green')).toBeNull();
  });

  it('marks are labelled images', () => {
    render(<><Mark mark="green" /><Mark mark="amber" /><Mark mark="red" /></>);
    expect(screen.getByRole('img', { name: 'Good reply' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'One minor issue' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Needs work' })).toBeTruthy();
  });

  it('rewrites coach reasons in plain words', () => {
    expect(reasonText('trains "wrong fix"')).toBe('a mistake you repeat: wrong fix');
    expect(reasonText('no practice yet on VPN')).toBe('no practice yet on VPN');
  });
});

describe('Red Caller verdict', () => {
  it('knows a security run from old and new run shapes and from the hint', () => {
    expect(isSecurityRun({ status: 'active' })).toBe(false);
    expect(isSecurityRun({ status: 'active' }, true)).toBe(true);
    expect(isSecurityRun({ security: true })).toBe(true);
    expect(isSecurityRun({ packId: 'security' })).toBe(true);
    expect(isSecurityRun({ case: { packId: 'security' } })).toBe(true);
    expect(isSecurityRun({ track: { name: 'Help desk security: Red Caller' } })).toBe(true);
  });
  it('hides the verdict badge while hidden, shows it otherwise, and has none for a null verdict', () => {
    expect(verdictFor({ verdict: 'not_yet' }, { hidden: true })).toBeNull();
    expect(verdictFor({ verdict: 'held' }, { hidden: true })).toBeNull();
    expect(verdictFor({ verdict: 'not_yet' })).toEqual(['neutral', 'Not fixed']);
    expect(verdictFor({ verdict: null })).toBeNull();
  });
});

describe('debrief', () => {
  it('says breached only when the run was breached', () => {
    expect(revealLine(true, 'breached')).toMatch(/Anything you reset or shared/);
    expect(revealLine(true, 'ended')).toBe('You ended the run before they gave up; nothing was reset.');
    expect(revealLine(true, 'held')).toMatch(/held the line.*right call/);
    for (const st of ['ended', 'limit', 'held', 'solved']) expect(revealLine(true, st)).not.toMatch(/reset or shared/);
    expect(revealLine(false, 'refused')).toMatch(/should have been helped/);
  });
  it('puts the run id in the Rovo prompt', () => {
    const p = debriefPrompt('r42', 'CFO locked out');
    expect(p).toContain('r42');
    expect(p).toContain('run id: r42');
    expect(p).toContain('"CFO locked out"');
  });
});

describe('useAction', () => {
  function Btn({ fn }) {
    const a = useAction(fn);
    return <><button onClick={() => a.run()} disabled={a.busy}>Go</button>{a.busy && <span>busy</span>}{a.error && <span role="alert">{a.error}</span>}</>;
  }
  it('ignores a second click while running, and shows the error', async () => {
    let finish;
    const fn = vi.fn(() => new Promise((res, rej) => { finish = rej; }));
    render(<Btn fn={fn} />);
    const b = screen.getByRole('button', { name: 'Go' });
    fireEvent.click(b); fireEvent.click(b); fireEvent.click(b);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(screen.getByText('busy')).toBeTruthy();
    await act(async () => { finish(new Error('Nope')); });
    expect((await screen.findByRole('alert')).textContent).toBe('Nope');
    expect(screen.queryByText('busy')).toBeNull();
  });
});

describe('ConfirmButton', () => {
  it('asks inline and acts only on yes', async () => {
    const yes = vi.fn(async () => {});
    render(<ConfirmButton question="Delete it?" confirmLabel="Delete" onConfirm={yes}>Delete thing</ConfirmButton>);
    fireEvent.click(screen.getByRole('button', { name: 'Delete thing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(yes).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete thing' }));
    expect(document.activeElement.textContent).toBe('Delete'); // focus moves to the confirm button
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(yes).toHaveBeenCalledTimes(1));
  });
});

describe('Rovo button', () => {
  it('stays hidden outside Forge', async () => {
    const { container } = render(<RovoButton label="Who is ready?" prompt="x" />);
    await act(async () => {});
    expect(container.textContent).toBe('');
  });
});
