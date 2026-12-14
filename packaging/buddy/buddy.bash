# bash completion for buddy
_buddy() {
  local cur prev
  COMPREPLY=()
  cur="${COMP_WORDS[COMP_CWORD]}"
  prev="${COMP_WORDS[COMP_CWORD-1]}"

  if [[ $COMP_CWORD -eq 1 ]]; then
    COMPREPLY=( $(compgen -W "run models doctor demo version help" -- "$cur") )
    return 0
  fi

  case "${COMP_WORDS[1]}" in
    run)
      case "$prev" in
        --base-url|--model|--system|--api-key-env|--max-steps) return 0 ;;
      esac
      COMPREPLY=( $(compgen -W "--base-url --model --system --api-key-env --max-steps --json --help" -- "$cur") )
      ;;
    models)
      case "$prev" in
        --base-url|--api-key-env) return 0 ;;
      esac
      COMPREPLY=( $(compgen -W "--base-url --api-key-env --json --help" -- "$cur") )
      ;;
    doctor)
      COMPREPLY=( $(compgen -W "--json --help" -- "$cur") )
      ;;
    demo|version|help)
      COMPREPLY=( $(compgen -W "--help" -- "$cur") )
      ;;
  esac
  return 0
}
complete -F _buddy buddy
