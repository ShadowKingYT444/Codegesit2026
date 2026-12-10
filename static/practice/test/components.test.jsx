// Unit tests for shared UI pieces: grade card, missing grade, useAction and the inline confirm.
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { GradeLines, GradeMissing, gradeMissing, parseSource, useAction, ConfirmButton, Mark, RovoButton, reasonText } from '../src/ui.jsx';

beforeEach(() => cleanup());

describe('grade card', () => {
  it('parses KB and SOP sources and leaves other sources alone', () => {
    expect(parseSource('KB-1: Do not reinstall first.')).toEqual({ id: 'KB-1', text: 'Do not reinstall first.' });
    expect(parseSource('SOP-4 – "Escalate only when three users report it."')).toEqual({ id: 'SOP-4', text: 'Escalate only when three users report it.' });
    expect(parseSource('Customer, reply 1: "Version says 6.1.3."')).toBeNull();
  });

  it('shows what the trainee wrote beside the rule, with a KB chip that opens the article', () => {
    const open = vi.fn();
    render(<GradeLines mark="red" onOpenSource={open} grade={{ errors: [{ type: 'wrong_fix', quote: 'Please reinstall', source: 'KB-1: Never reinstall first.' }, { type: 'skipped_required_step', quote: 'x', source: 'SOP-1: Verify first.' }], good: '' }} />);
    expect(screen.getAllByText('You wrote').length).toBe(2);
    expect(screen.getByText('“Never reinstall first.”')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open KB-1 in the knowledge base' }));
    expect(open).toHaveBeenCalledWith('KB-1', 'Never reinstall first.');
    expect(screen.queryByRole('button', { name: /SOP-1/ })).toBeNull(); // SOPs are not in the KB panel
    expect(screen.getAllByRole('img', { name: 'Serious issue' }).length).toBe(2);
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
