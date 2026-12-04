"use client"

import * as React from "react"

import { Input } from "@/components/ui/input"

type CantidadInputProps = Omit<React.ComponentProps<"input">, "value" | "onChange" | "type"> & {
  value: number
  onValueChange: (value: number) => void
}

const aNumero = (texto: string) => parseFloat(texto.replace(",", ".")) || 0

// Input de cantidad con hasta 3 decimales (acepta punto o coma).
// Guarda el texto aparte para no borrar valores a medio escribir como "1." o "0,0".
export function CantidadInput({ value, onValueChange, onBlur, ...props }: CantidadInputProps) {
  const [texto, setTexto] = React.useState(String(value))

  // Sincroniza solo si el valor cambió desde fuera
  React.useEffect(() => {
    setTexto((actual) => (aNumero(actual) === Number(value) ? actual : String(value)))
  }, [value])

  return (
    <Input
      {...props}
      type="text"
      inputMode="decimal"
      value={texto}
      onChange={(e) => {
        const nuevo = e.target.value
        if (!/^\d{0,7}([.,]\d{0,3})?$/.test(nuevo)) return
        setTexto(nuevo)
        onValueChange(aNumero(nuevo))
      }}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => {
        setTexto(String(aNumero(texto)))
        onBlur?.(e)
      }}
    />
  )
}
