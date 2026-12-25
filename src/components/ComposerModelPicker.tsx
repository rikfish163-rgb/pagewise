'use client';

import { useCallback, useState } from 'react';
import { Select } from '@base-ui/react/select';
import { Check, ChevronDown } from 'lucide-react';
import './composer-model-picker.css';

type ModelOption = { value: string; label: string; description?: string };

export default function ComposerModelPicker({ label, value, options, onChange, placeholder, note, describedBy, disabled, lowCredits }: {
  label: string;
  value: string | null;
  options: ModelOption[];
  onChange: (id: string) => void;
  placeholder?: string;
  note?: string;
  describedBy?: string;
  disabled?: boolean;
  lowCredits?: boolean;
}) {
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  // Keep the options inside the discussion dialog's accessible tree on narrow screens.
  const locatePanel = useCallback((button: HTMLButtonElement | null) => {
    setPanel(button?.closest<HTMLElement>('.margin-panel') ?? null);
  }, []);
  const selected = options.find(option => option.value === value);

  return (
    <Select.Root<string> value={value} items={options} modal={false} disabled={disabled || !options.length}
      onValueChange={id => { if (id !== null) onChange(id); }}>
      <Select.Trigger ref={locatePanel} type="button" className="composer-model-trigger" aria-label={label}
        aria-describedby={describedBy} title={[selected?.label, selected?.description].filter(Boolean).join(' · ') || placeholder}>
        <span className="composer-credit-dot" data-low={lowCredits} aria-hidden="true" />
        <Select.Value className="composer-model-value" placeholder={placeholder} />
        {note && <span className="composer-model-note">{note}</span>}
        <ChevronDown size={13} aria-hidden="true" />
      </Select.Trigger>
      <Select.Portal container={panel ?? undefined}>
        <Select.Positioner className="composer-model-positioner" side="top" align="start" sideOffset={4}
          positionMethod="fixed" alignItemWithTrigger={false} collisionBoundary={panel ?? undefined} collisionPadding={6}>
          <Select.Popup className="composer-model-list" aria-label={label}>
            {options.map(option => (
              <Select.Item className="composer-model-option" key={option.value} value={option.value} label={option.label}>
                <span className="composer-model-copy">
                  <Select.ItemText render={<span />}>{option.label}</Select.ItemText>
                  {option.description && <small>{option.description}</small>}
                </span>
                <Select.ItemIndicator className="composer-model-check">
                  <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
