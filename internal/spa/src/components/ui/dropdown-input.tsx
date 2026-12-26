import {
  Autocomplete,
  type AutocompleteCandidateMode,
  type AutocompleteOption,
  type AutocompleteProps,
} from './autocomplete'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './select'
import { cn } from '@/lib/utils'

export type DropdownInputProps = Omit<AutocompleteProps, 'multiple'> & {
  /** Enable type-to-filter autocomplete mode on the dropdown input. */
  autocomplete?: boolean
  /** Candidate presentation when autocomplete is enabled (default list). */
  candidateMode?: AutocompleteCandidateMode
  multiple?: boolean
}

/**
 * Dropdown input that can switch to autocomplete mode.
 * Disabled: renders the standard select trigger. Enabled: renders a plain text
 * input with shadow/list candidates, keyboard apply (Tab/Enter/Space), and
 * in-box chips when `multiple`.
 */
export function DropdownInput({
  autocomplete = false,
  multiple = false,
  options,
  value,
  onChange,
  candidateMode = 'list',
  placeholder,
  disabled,
  invalid,
  ariaLabel,
  ariaDescribedBy,
  id,
  className,
  compact,
  ...autocompleteProps
}: DropdownInputProps) {
  if (autocomplete || multiple) {
    return (
      <Autocomplete
        {...autocompleteProps}
        multiple={multiple}
        options={options}
        value={value}
        onChange={onChange}
        candidateMode={candidateMode}
        placeholder={placeholder}
        disabled={disabled}
        invalid={invalid}
        ariaLabel={ariaLabel}
        ariaDescribedBy={ariaDescribedBy}
        id={id}
        className={className}
        compact={compact}
      />
    )
  }

  const current = Array.isArray(value)
    ? String(value[0] ?? '')
    : value == null
      ? ''
      : String(value)

  return (
    <Select
      value={current || undefined}
      disabled={disabled}
      onValueChange={(next) => onChange?.(next)}
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={invalid || undefined}
        className={cn(
          compact &&
            'h-8 w-full min-w-0 border-transparent bg-transparent px-2 text-sm shadow-none focus-visible:border-[var(--kg-border)] focus-visible:bg-[var(--kg-surface)]',
          className,
        )}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export type { AutocompleteCandidateMode, AutocompleteOption }
