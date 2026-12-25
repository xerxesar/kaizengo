import {
  Autocomplete,
  type AutocompleteCandidateMode,
  type AutocompleteOption,
} from '@/components/ui/autocomplete'

export type MultiOption = AutocompleteOption

type Props = {
  options: MultiOption[]
  value?: string[]
  onChange?: (value: string[]) => void
  placeholder?: string
  className?: string
  disabled?: boolean
  allowCustom?: boolean
  /** Inline ghost completion (`shadow`) or candidate list below (`list`). */
  candidateMode?: AutocompleteCandidateMode
}

export function SearchableMultiSelect({
  options,
  value = [],
  onChange,
  placeholder = 'Search…',
  className,
  disabled,
  allowCustom,
  candidateMode = 'list',
}: Props) {
  return (
    <Autocomplete
      multiple
      options={options}
      value={value}
      onChange={(next) =>
        onChange?.(Array.isArray(next) ? next : next ? [next] : [])
      }
      placeholder={placeholder}
      className={className}
      disabled={disabled}
      allowCustom={allowCustom}
      candidateMode={candidateMode}
    />
  )
}
