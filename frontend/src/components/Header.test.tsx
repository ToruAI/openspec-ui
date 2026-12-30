import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Header } from './Header';

// useTheme touches localStorage, which is not usable in this test environment.
vi.mock('../hooks/useTheme', () => ({
  useTheme: () => ({ theme: 'light', toggle: vi.fn() }),
}));

describe('Header', () => {
  const baseProps = {
    currentView: 'kanban' as const,
    onViewChange: vi.fn(),
    sources: [],
    selectedSourceId: null,
    onSourceChange: vi.fn(),
  };

  it('shows the running version linking to the changelog', () => {
    render(<Header {...baseProps} version="0.2.0" changelogUrl="https://example.test/CHANGELOG.md" />);
    const badge = screen.getByText('v0.2.0');
    expect(badge.closest('a')).toHaveAttribute('href', 'https://example.test/CHANGELOG.md');
  });

  it('shows no badge until the version is known', () => {
    render(<Header {...baseProps} />);
    expect(screen.queryByText(/^v\d/)).not.toBeInTheDocument();
  });

  it('offers only the alerts this browser has: over plain http, the sound alone', () => {
    const onToggle = vi.fn();
    render(<Header {...baseProps} alerts={{ sound: { state: 'muted', onToggle, onPlay: vi.fn() } }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Alerts: the sound waits for a click on this page' }));
    expect(screen.queryByRole('switch', { name: 'Notification' })).not.toBeInTheDocument();
    const sound = screen.getByRole('switch', { name: 'Sound' });
    expect(sound).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/silent until you click anywhere/)).toBeInTheDocument();
    fireEvent.click(sound);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('shows no bell where the browser has neither', () => {
    render(<Header {...baseProps} alerts={{}} />);
    expect(screen.queryByRole('button', { name: /change needs me|Alerts/ })).not.toBeInTheDocument();
  });
});
