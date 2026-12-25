import {
  Autocomplete,
  type AutocompleteCandidateMode,
  type AutocompleteOption,
} from '@/components/ui/autocomplete'

export type ComboboxOption = AutocompleteOption

type Props = {
  options: ComboboxOption[]
  value?: string
  onChange?: (value: string) => void
  placeholder?: string
  className?: string
  disabled?: boolean
  /** Keep typed text when it is not in the option list (e.g. $.input paths). */
  allowCustom?: boolean
  /** Inline ghost completion (`shadow`) or candidate list below (`list`). */
  candidateMode?: AutocompleteCandidateMode
}

export function SearchableCombobox({
  options,
  value = '',
  onChange,
  placeholder = 'Search…',
  className,
  disabled,
  allowCustom,
  candidateMode = 'list',
}: Props) {
  return (
    <Autocomplete
      options={options}
      value={value}
      onChange={(next) => onChange?.(typeof next === 'string' ? next : next[0] ?? '')}
      placeholder={placeholder}
      className={className}
      disabled={disabled}
      allowCustom={allowCustom}
      candidateMode={candidateMode}
    />
  )
}
