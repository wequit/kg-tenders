'use client';

import { useEffect, useState } from 'react';

// Числовое поле, которое можно очистить: пока вводят, держим строку; пустое = 0 только для расчёта.
export default function NumInput({ value, onChange, ...rest }: { value: number; onChange: (n: number) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const [s, setS] = useState(String(value ?? ''));
  useEffect(() => { if ((Number(s.replace(',', '.')) || 0) !== value) setS(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <input type="number" inputMode="decimal" {...rest} value={s} onChange={(e) => { setS(e.target.value); onChange(Number(e.target.value.replace(',', '.')) || 0); }} />;
}
