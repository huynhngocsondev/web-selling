import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

type PendingNavigation = { kind: 'link'; to: string } | { kind: 'history'; delta: number };

interface HistoryGuardRegistration {
  currentIndex: number | null;
  currentUrl: string;
  onBlocked: (
    pending: Extract<PendingNavigation, { kind: 'history' }>,
    activeElement: HTMLElement | null,
  ) => void;
}

const historyGuards = new Map<symbol, HistoryGuardRegistration>();
let historyRestoration: { index: number | null; url: string; onRestored: () => void } | null = null;
let proceedingThroughHistory = false;
let confirmedNavigation = false;

function interceptPopState(event: PopStateEvent) {
  if (proceedingThroughHistory) return;

  if (historyRestoration) {
    event.stopImmediatePropagation();
    const restoration = historyRestoration;
    const eventState = event.state as { idx?: unknown } | null;
    const eventIndex = typeof eventState?.idx === 'number' ? eventState.idx : null;
    if (eventIndex === restoration.index && window.location.href === restoration.url) {
      historyRestoration = null;
      restoration.onRestored();
    } else if (eventIndex !== null && restoration.index !== null) {
      const correction = restoration.index - eventIndex;
      if (correction !== 0) window.history.go(correction);
    } else if (window.location.href !== restoration.url) {
      window.history.go(1);
    }
    return;
  }

  const owner = Array.from(historyGuards.values()).at(-1);
  if (!owner) return;

  const targetState = event.state as { idx?: unknown } | null;
  const targetIndex =
    typeof targetState?.idx === 'number'
      ? targetState.idx
      : owner.currentIndex === null
        ? null
        : owner.currentIndex - 1;
  if (owner.currentIndex === null || targetIndex === null) return;
  const delta = targetIndex - owner.currentIndex;
  if (delta === 0) return;

  event.stopImmediatePropagation();
  const activeElement = document.activeElement;
  const visibleFocus =
    activeElement instanceof HTMLElement && activeElement.getClientRects().length > 0 ? activeElement : null;
  historyRestoration = {
    index: owner.currentIndex,
    url: owner.currentUrl,
    onRestored: () => owner.onBlocked({ kind: 'history', delta }, visibleFocus),
  };
  window.history.go(-delta);
}

// Register before BrowserRouter's own history listener so a blocked POP never updates router state.
if (typeof window !== 'undefined') window.addEventListener('popstate', interceptPopState, true);

export default function useUnsavedNavigationGuard(isDirty: boolean) {
  const navigate = useNavigate();
  const [pendingNavigation, setPendingNavigation] = useState<PendingNavigation | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const registrationId = useRef(Symbol('unsaved-navigation-guard'));

  useEffect(() => {
    const id = registrationId.current;
    if (!isDirty) {
      historyGuards.delete(id);
      return;
    }

    const indexState = window.history.state as { idx?: unknown } | null;
    const currentIndex = typeof indexState?.idx === 'number' ? indexState.idx : null;
    historyGuards.delete(id);
    historyGuards.set(id, {
      currentIndex,
      currentUrl: window.location.href,
      onBlocked: (pending, activeElement) => {
        if (!historyGuards.has(id)) return;
        if (pendingNavigation !== null) return;
        if (activeElement) triggerRef.current = activeElement;
        setPendingNavigation(pending);
      },
    });

    const onInternalLink = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const target = event.target instanceof Element ? event.target : null;
      const link = target?.closest<HTMLAnchorElement>('a[href]');
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;

      const destination = new URL(link.href, window.location.href);
      if (destination.origin !== window.location.origin || destination.href === window.location.href) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      triggerRef.current = link;
      setPendingNavigation({
        kind: 'link',
        to: `${destination.pathname}${destination.search}${destination.hash}`,
      });
    };

    document.addEventListener('click', onInternalLink, true);
    return () => {
      historyGuards.delete(id);
      document.removeEventListener('click', onInternalLink, true);
    };
  }, [isDirty, navigate, pendingNavigation]);

  const proceedHistory = useCallback((delta: number) => {
    proceedingThroughHistory = true;
    const resetProceeding = () => {
      proceedingThroughHistory = false;
    };
    window.addEventListener('popstate', resetProceeding, { capture: true, once: true });
    window.history.go(delta);
    window.setTimeout(resetProceeding, 2000);
  }, []);

  const followNavigation = useCallback(
    (requestedNavigation: PendingNavigation) => {
      confirmedNavigation = true;
      window.setTimeout(() => {
        confirmedNavigation = false;
      }, 2000);
      if (requestedNavigation.kind === 'link') navigate(requestedNavigation.to);
      else proceedHistory(requestedNavigation.delta);
    },
    [navigate, proceedHistory],
  );

  useEffect(() => {
    if (isDirty || !pendingNavigation) return;
    setPendingNavigation(null);
    followNavigation(pendingNavigation);
  }, [isDirty, followNavigation, pendingNavigation]);

  useEffect(() => {
    if (!isDirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (confirmedNavigation) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [isDirty]);

  function stay() {
    setPendingNavigation(null);
  }

  function leave() {
    const requestedNavigation = pendingNavigation;
    if (!requestedNavigation) return;
    setPendingNavigation(null);
    followNavigation(requestedNavigation);
  }

  return {
    pendingNavigation,
    triggerRef,
    stay,
    leave,
  };
}
