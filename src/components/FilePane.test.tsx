import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FilePane, { type PaneEntry } from './FilePane';
import { Provider } from './ui/provider';

const entries: PaneEntry[] = [
  {
    key: '/a.txt',
    name: 'a.txt',
    path: '/a.txt',
    isDir: false,
    isFile: true,
    size: 10,
    modified: 1_700_000_000,
  },
  {
    key: '/b.txt',
    name: 'b.txt',
    path: '/b.txt',
    isDir: false,
    isFile: true,
    size: 20,
    modified: 1_700_000_100,
  },
];

const renderPane = (reveal: { path: string; nonce: number } | null) =>
  render(
    <Provider>
      <FilePane
        title="Local"
        path="/"
        parent={null}
        entries={entries}
        isLoading={false}
        error={null}
        emptyLabel="This folder is empty."
        pathPlaceholder="Path"
        upLabel="Up one folder"
        refreshLabel="Refresh"
        onOpen={vi.fn()}
        onUp={vi.fn()}
        onRefresh={vi.fn()}
        onPathSubmit={vi.fn()}
        reveal={reveal}
      />
    </Provider>,
  );

const rowFor = (name: string): HTMLElement => {
  const row = screen.getByText(name).closest<HTMLElement>('[data-pane-row]');
  expect(row).not.toBeNull();
  return row!;
};

describe('FilePane reveal', () => {
  it('selects and scrolls to a revealed entry', () => {
    const scrollIntoView = vi.mocked(Element.prototype.scrollIntoView);
    scrollIntoView.mockClear();
    renderPane({ path: '/b.txt', nonce: 1 });

    expect(rowFor('b.txt')).toHaveAttribute('aria-selected', 'true');
    expect(rowFor('a.txt')).toHaveAttribute('aria-selected', 'false');
    expect(scrollIntoView).toHaveBeenCalled();

    fireEvent.click(rowFor('a.txt'));
    expect(rowFor('a.txt')).toHaveAttribute('aria-selected', 'true');
    expect(rowFor('b.txt')).toHaveAttribute('aria-selected', 'false');
  });

  it('applies a new reveal even when the path was already revealed', () => {
    const { rerender } = renderPane({ path: '/b.txt', nonce: 1 });
    expect(rowFor('b.txt')).toHaveAttribute('aria-selected', 'true');

    rerender(
      <Provider>
        <FilePane
          title="Local"
          path="/"
          parent={null}
          entries={entries}
          isLoading={false}
          error={null}
          emptyLabel="This folder is empty."
          pathPlaceholder="Path"
          upLabel="Up one folder"
          refreshLabel="Refresh"
          onOpen={vi.fn()}
          onUp={vi.fn()}
          onRefresh={vi.fn()}
          onPathSubmit={vi.fn()}
          reveal={{ path: '/a.txt', nonce: 2 }}
        />
      </Provider>,
    );
    expect(rowFor('a.txt')).toHaveAttribute('aria-selected', 'true');
    expect(rowFor('b.txt')).toHaveAttribute('aria-selected', 'false');
  });
});
