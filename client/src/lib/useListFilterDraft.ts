import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useLocation, useNavigationType } from 'react-router';

export type ListFilterDraft = Record<string, string>;

export default function useListFilterDraft<T extends ListFilterDraft>(
  applied: T,
): [T, Dispatch<SetStateAction<T>>] {
  const location = useLocation();
  const navigationType = useNavigationType();
  const appliedKey = JSON.stringify(applied);
  const appliedRef = useRef(applied);
  const previousRef = useRef({ appliedKey, locationKey: location.key });
  const [draft, setDraft] = useState<T>(applied);
  appliedRef.current = applied;

  useEffect(() => {
    const appliedChanged = previousRef.current.appliedKey !== appliedKey;
    const historyNavigation = navigationType === 'POP' && previousRef.current.locationKey !== location.key;
    if (appliedChanged || historyNavigation) setDraft(appliedRef.current);
    previousRef.current = { appliedKey, locationKey: location.key };
  }, [appliedKey, location.key, navigationType]);

  return [draft, setDraft];
}
