import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { FileSpreadsheet, Plus, Trophy, Upload } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import {
  ActionTile, Button, CopyLinkButton, Dialog, Notice, PageAction, PageHeader, SegmentedControl,
  Select, Switch, TextArea, TextField,
} from './index';

describe('Shared controls', () => {
  it('only submits forms when explicitly requested', () => {
    const html = renderToStaticMarkup(
      <form>
        <Button>Add a player</Button>
        <Button type="submit">Start game</Button>
      </form>,
    );
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Add a player</);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Start game</);
  });

  it('keeps visible field labels attached to the input or note they describe', () => {
    const html = renderToStaticMarkup(
      <form>
        <TextField label="Game name" maxLength={80} />
        <TextArea label="Edit note" defaultValue="Deal left" />
      </form>,
    );
    expect(html).toMatch(/<label[^>]*>Game name<input[^>]*maxLength="80"[^>]*><\/label>/i);
    expect(html).toMatch(/<label[^>]*>Edit note<textarea[^>]*>Deal left<\/textarea><\/label>/);
  });

  it('keeps an accessible name on compact fields without a visible label', () => {
    const html = renderToStaticMarkup(
      <form>
        <TextField type="search" aria-label="Search games" />
        <TextArea aria-label="New note" disabled />
      </form>,
    );
    expect(html).toMatch(/<input[^>]*aria-label="Search games"/);
    expect(html).toMatch(/<textarea[^>]*aria-label="New note"[^>]*disabled=""/);
    expect(html).not.toContain('<label');
  });

  it('keeps a named native select and the current numeric choice when a filter mixes numbers and text', () => {
    const html = renderToStaticMarkup(
      <Select<'all' | 5>
        label="Based on"
        value={5}
        options={[{ value: 'all', label: 'All games' }, { value: 5, label: 'Last 5' }]}
        onChange={() => {}}
      />,
    );
    expect(html).toMatch(/<select[^>]*aria-label="Based on"/);
    expect(html).toContain('<option value="all">All games</option>');
    expect(html).toMatch(/<option[^>]*selected=""[^>]*>Last 5<\/option>/);
  });

  it('uses the right native control for navigation, downloads and in-page actions', () => {
    const html = renderToStaticMarkup(
      <StaticRouter location="/">
        <ActionTile title="Tournaments" icon={Trophy} to="/play/tournaments" />
        <ActionTile title="Scoresheet" icon={FileSpreadsheet} href="/sheet.xlsx" download="Scoresheet.xlsx" />
        <ActionTile title="Import" icon={Upload} disabled onClick={() => {}} />
      </StaticRouter>,
    );
    expect(html).toMatch(/<a [^>]*href="\/play\/tournaments"/);
    expect(html).toMatch(/<a [^>]*href="\/sheet.xlsx"[^>]*download="Scoresheet.xlsx"/);
    expect(html).toMatch(/<button [^>]*type="button"[^>]*disabled=""/);
  });

  it('keeps header actions named and usable without their icons', () => {
    const html = renderToStaticMarkup(
      <StaticRouter location="/">
        <PageHeader title="History" actions={<PageAction icon={Plus} to="/new">New game</PageAction>} />
        <PageHeader title="Tournaments" actions={
          <PageAction icon={Plus} aria-label="New tournament" onClick={() => {}}>New</PageAction>
        } />
        <PageHeader title="Review game" actions={
          <PageAction icon={Upload} disabled onClick={() => {}}>Import</PageAction>
        } />
      </StaticRouter>,
    );
    expect(html).toMatch(/<a [^>]*href="\/new"[^>]*><svg[^>]*aria-hidden="true".*?<\/svg>New game<\/a>/);
    expect(html).toMatch(/<button [^>]*aria-label="New tournament"[^>]*><svg.*?<\/svg>New<\/button>/);
    expect(html).toMatch(/<button [^>]*disabled=""[^>]*><svg.*?<\/svg>Import<\/button>/);
  });

  it('exposes the switch state and links its explanation to the control', () => {
    const html = renderToStaticMarkup(
      <Switch label="Super scorer" description="Record cards" checked onChange={() => {}} />,
    );
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toMatch(/aria-describedby="([^"]+)"[^>]*>.*id="\1"[^>]*>Record cards</);
  });

  it('associates the same permission notice with both ways to include a link', () => {
    const html = renderToStaticMarkup(
      <>
        <Switch label="Include game link" aria-describedby="access" checked={false} onChange={() => {}} />
        <CopyLinkButton href="/games/1" aria-describedby="access" />
        <p id="access">Anyone with the link can edit scores.</p>
      </>,
    );
    expect(html.match(/<button[^>]*aria-describedby="access"/g)).toHaveLength(2);
  });

  it('distinguishes the current view from a view with a notification', () => {
    const html = renderToStaticMarkup(
      <SegmentedControl
        label="Game view"
        options={[
          { value: 'board', label: 'Board' },
          { value: 'notes', label: 'Notes', indicator: 'has notes' },
        ]}
        value="board"
        onChange={() => {}}
      />,
    );
    expect(html).toMatch(/aria-pressed="true"[^>]*>Board</);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Notes, has notes"/);
  });

  it('names the dialog and prevents closing during a save', () => {
    const html = renderToStaticMarkup(
      <Dialog title="Edit round" busy onClose={() => {}}>Saving…</Dialog>,
    );
    expect(html).toMatch(/aria-labelledby="([^"]+)"[^>]*>.*id="\1">Edit round</);
    expect(html).toMatch(/<button[^>]*aria-label="Close"[^>]*disabled=""/);
  });

  it('announces errors immediately and uses a status message for confirmations', () => {
    expect(renderToStaticMarkup(<Notice>Could not save</Notice>)).toContain('role="alert"');
    expect(renderToStaticMarkup(<Notice tone="success">Saved</Notice>)).toContain('role="status"');
  });
});
