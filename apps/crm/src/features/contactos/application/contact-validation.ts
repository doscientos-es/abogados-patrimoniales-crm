const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE'
const CIF_LETTERS = 'JABCDEFGHI'

export function validateSpanishDocument(
  raw: string,
): { message: string; blocking: boolean } | null {
  const value = raw.toUpperCase().replace(/[\s.-]/g, '')
  if (/^(?:[0-9]{8}|[XYZ][0-9]{7})[A-Z]$/.test(value)) {
    const digits = value.slice(0, -1).replace(/^[XYZ]/, (letter) => String('XYZ'.indexOf(letter)))
    return DNI_LETTERS[Number(digits) % 23] === value.at(-1)
      ? null
      : { message: 'La letra de control del DNI o NIE no es válida.', blocking: true }
  }
  if (/^(?:[0-9]{1,7}|[XYZ][0-9]{1,6})[A-Z]$/.test(value)) {
    return {
      message:
        'El DNI debe tener ocho números y una letra. El NIE lleva una letra, siete números y una letra de control.',
      blocking: true,
    }
  }
  if (/^(?:[0-9]{1,8}|[XYZ][0-9]{1,7})$/.test(value)) {
    return {
      message:
        'El documento parece incompleto. Si es un DNI o NIE, revisa los números y la letra final.',
      blocking: false,
    }
  }
  if (!/^[ABCDEFGHJKLMNPQRSUVW][0-9]{7}[0-9A-Z]$/.test(value)) return null
  const first = value.charAt(0)
  let sum = 0
  for (let index = 1; index <= 7; index++) {
    const digit = Number(value.charAt(index)) * (index % 2 === 1 ? 2 : 1)
    sum += digit > 9 ? digit - 9 : digit
  }
  const control = (10 - (sum % 10)) % 10
  const last = value.at(-1)
  const valid = 'KPQRSW'.includes(first)
    ? last === CIF_LETTERS[control]
    : 'ABEH'.includes(first)
      ? last === String(control)
      : last === String(control) || last === CIF_LETTERS[control]
  return valid ? null : { message: 'El dígito de control del CIF no es válido.', blocking: true }
}

export function validContactEmail(value: string): boolean {
  return !value.trim() || /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(value.trim())
}
