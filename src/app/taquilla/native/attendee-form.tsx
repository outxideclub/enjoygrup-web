"use client";

import { DOCUMENT_TYPES, isDocumentNumber, isEmail, isPhone } from "@/lib/checkout/validation";
import type { FVField, FVQuestion } from "@/lib/fourvenues/types";
import { CheckField, SelectField, TextAreaField, TextField } from "./fields";

// Modelo y validación del formulario de datos (asistente, reserva, lista).
// Los campos vienen de `rate.fields[]` de Fourvenues; la validación usa las
// MISMAS reglas que las rutas de servidor (isEmail/isPhone) para que el
// cliente nunca deje pasar algo que el servidor vaya a rechazar.

export interface FormValues {
  /** Por slug de campo (full_name, email, phone, birthday…). */
  values: Record<string, string>;
  /** Por _id de pregunta. */
  answers: Record<string, string>;
}

/** Clave de traducción del error por campo (slug o "q:{id}"). */
export type FormErrors = Record<string, string>;

/** Prefijo por defecto del teléfono (público mayoritariamente español). */
export const PHONE_PREFIX = "+34 ";

export function emptyForm(): FormValues {
  return { values: { phone: PHONE_PREFIX }, answers: {} };
}

/** Campos mínimos cuando la tarifa no declara ninguno: sin email no hay entradas. */
export const DEFAULT_FIELDS: FVField[] = [
  { slug: "full_name", type: "text", required: true, label: "" },
  { slug: "email", type: "email", required: true, label: "" },
  { slug: "phone", type: "tel", required: false, label: "" },
];

/** Datos de contacto de una reserva VIP (todos obligatorios) + observaciones. */
export const BOOKING_FIELDS: FVField[] = [
  { slug: "full_name", type: "text", required: true, label: "" },
  { slug: "email", type: "email", required: true, label: "" },
  { slug: "phone", type: "tel", required: true, label: "" },
  { slug: "observations", type: "textarea", required: false, label: "" },
];

/** Datos de una inscripción en lista. */
export const LIST_FIELDS: FVField[] = [
  { slug: "full_name", type: "text", required: true, label: "" },
  { slug: "email", type: "email", required: true, label: "" },
];

export function effectiveFields(fields: FVField[] | undefined): FVField[] {
  return Array.isArray(fields) && fields.length > 0 ? fields : DEFAULT_FIELDS;
}

/** Un teléfono que solo trae el prefijo cuenta como vacío. */
export function phoneValue(raw: string): string {
  const v = raw.trim();
  return /^\+?\d{0,3}$/.test(v.replace(/\s+/g, "")) ? "" : v;
}

// Slugs con los que Fourvenues puede pedir el documento de identidad; en el
// cuerpo al servidor viajan siempre como personal_document_type/_number.
export const DOC_TYPE_SLUGS: ReadonlySet<string> = new Set(["personal_document_type", "document_type"]);
export const DOC_NUMBER_SLUGS: ReadonlySet<string> = new Set(["personal_document_number", "document_number", "dni"]);

const LABEL_KEY: Record<string, string> = {
  full_name: "checkout.fullName",
  email: "checkout.email",
  phone: "checkout.phone",
  birthday: "checkout.birthday",
  birthdate: "checkout.birthday",
  observations: "checkout.observations",
  personal_document_type: "checkout.documentType",
  document_type: "checkout.documentType",
  personal_document_number: "checkout.documentNumber",
  document_number: "checkout.documentNumber",
  dni: "checkout.documentNumber",
};

const DOC_TYPE_LABEL_KEY: Record<(typeof DOCUMENT_TYPES)[number], string> = {
  dni: "checkout.docDni",
  nie: "checkout.docNie",
  passport: "checkout.docPassport",
  other: "checkout.docOther",
};

/** Etiqueta traducida para los slugs conocidos; si no, la de Fourvenues. */
export function fieldLabel(field: FVField, t: (key: string) => string): string {
  const key = LABEL_KEY[field.slug];
  return key ? t(key) : field.label || field.slug;
}

function isEmpty(field: FVField, raw: string): boolean {
  const v = raw.trim();
  if (field.slug === "phone" || field.type === "tel") return phoneValue(v) === "";
  return v === "";
}

// Sin «Confirma tu email» (decisión del 30-nov-2026, punto 49; UXP-39, FOR-13):
// Fourvenues no lo pide (POST /tickets/checkout y /bookings/checkout llevan un
// solo `email`) y el resumen enseña el email antes de pagar para revisarlo.
export function validateForm(form: FormValues, fields: FVField[], questions: FVQuestion[]): FormErrors {
  const errors: FormErrors = {};
  for (const field of fields) {
    const raw = form.values[field.slug] ?? "";
    const empty = isEmpty(field, raw);
    if (field.required && empty) {
      errors[field.slug] = "checkout.required";
      continue;
    }
    if (empty) continue;
    const v = raw.trim();
    if (field.slug === "email" || field.type === "email") {
      if (!isEmail(v)) errors[field.slug] = "checkout.invalidEmail";
    } else if (field.slug === "phone" || field.type === "tel") {
      if (!isPhone(v)) errors[field.slug] = "checkout.invalidPhone";
    } else if (DOC_NUMBER_SLUGS.has(field.slug)) {
      if (!isDocumentNumber(v)) errors[field.slug] = "checkout.invalidDocument";
    }
  }

  for (const q of questions) {
    if (q.required && !(form.answers[q._id] ?? "").trim()) errors[`q:${q._id}`] = "checkout.required";
  }
  return errors;
}

/**
 * Etiqueta del primer campo con error (para "Falta: …" en la barra). El orden
 * es el del formulario, no el del objeto de errores.
 */
export function firstErrorLabel(
  errors: FormErrors,
  fields: FVField[],
  questions: FVQuestion[],
  t: (key: string) => string,
): string | null {
  for (const field of fields) {
    if (errors[field.slug]) return fieldLabel(field, t);
  }
  for (const q of questions) {
    if (errors[`q:${q._id}`]) return q.label;
  }
  return null;
}

const AUTOCOMPLETE: Record<string, string> = {
  full_name: "name",
  email: "email",
  phone: "tel",
  birthday: "bday",
  birthdate: "bday",
};

interface AttendeeFieldsProps {
  /** Prefijo de ids DOM (único por formulario). */
  idPrefix: string;
  fields: FVField[];
  questions: FVQuestion[];
  form: FormValues;
  errors: FormErrors;
  /** Claves (slug / q:id) cuyo error está a la vista. */
  shown: Record<string, boolean>;
  /** Pide mostrar u ocultar el error de una clave (lo guarda el flujo). */
  onShownChange: (key: string, shown: boolean) => void;
  /**
   * Formularios de 6 o más campos (entradas y mesas, UXP-53): al salir de un
   * campo con formato que ya tiene algo escrito, su error se enseña. Nunca el
   * de «Obligatorio» antes de enviar. En la lista (≤ 5 campos), solo al enviar.
   */
  revealOnBlur: boolean;
  onValue: (slug: string, value: string) => void;
  onAnswer: (questionId: string, value: string) => void;
  t: (key: string) => string;
}

/**
 * Pinta los campos de `rate.fields[]` (y las preguntas). Los errores se
 * calculan siempre, pero solo se enseñan los de `shown`: los revela el flujo
 * al pulsar Continuar (todos) o este componente al salir de un campo con
 * formato (revealOnBlur); al corregir un campo su error se va y no vuelve
 * mientras se escribe (UXP-53/54). data-testid = `input-{slug}` (input-full_name,
 * input-email, input-phone, input-birthday, input-observations…).
 */
export function AttendeeFields({
  idPrefix,
  fields,
  questions,
  form,
  errors,
  shown,
  onShownChange,
  revealOnBlur,
  onValue,
  onAnswer,
  t,
}: AttendeeFieldsProps) {
  const errorFor = (key: string) => (shown[key] && errors[key] ? t(errors[key]) : undefined);
  const onBlur = (key: string) => {
    if (revealOnBlur && errors[key] && errors[key] !== "checkout.required") onShownChange(key, true);
  };
  // Al escribir, un error a la vista se retira en cuanto el valor es válido.
  const afterChange = (key: string, next: FormValues) => {
    if (shown[key] && !validateForm(next, fields, questions)[key]) onShownChange(key, false);
  };
  const setValue = (slug: string, v: string) => {
    onValue(slug, v);
    afterChange(slug, { ...form, values: { ...form.values, [slug]: v } });
  };
  const setAnswer = (questionId: string, v: string) => {
    onAnswer(questionId, v);
    afterChange(`q:${questionId}`, { ...form, answers: { ...form.answers, [questionId]: v } });
  };

  return (
    <div className="space-y-4">
      {fields.map((field) => {
        const slug = field.slug;
        const id = `${idPrefix}-${slug}`;
        const testId = `input-${slug}`;
        const common = {
          id,
          testId,
          label: fieldLabel(field, t),
          value: form.values[slug] ?? "",
          onChange: (v: string) => setValue(slug, v),
          onBlur: () => onBlur(slug),
          error: errorFor(slug),
          required: field.required,
        };

        if (field.type === "textarea" || slug === "observations") {
          return <TextAreaField key={slug} {...common} maxLength={500} />;
        }
        if (DOC_TYPE_SLUGS.has(slug)) {
          // Tipo de documento: lista cerrada (dni/nie/passport/other), como la API.
          return (
            <SelectField
              key={slug}
              {...common}
              options={DOCUMENT_TYPES.map((d) => ({ value: d, label: t(DOC_TYPE_LABEL_KEY[d]) }))}
            />
          );
        }
        if (DOC_NUMBER_SLUGS.has(slug)) {
          return <TextField key={slug} {...common} maxLength={32} autoComplete="off" />;
        }
        if (field.type === "dropdown" && Array.isArray(field.items)) {
          return (
            <SelectField
              key={slug}
              {...common}
              options={field.items.map((item) => ({ value: item, label: item }))}
            />
          );
        }
        if (slug === "email" || field.type === "email") {
          return <TextField key={slug} {...common} type="email" autoComplete="email" inputMode="email" />;
        }
        if (slug === "phone" || field.type === "tel") {
          return <TextField key={slug} {...common} type="tel" autoComplete="tel" inputMode="tel" />;
        }
        if (slug === "birthday" || slug === "birthdate" || field.type === "date") {
          return <TextField key={slug} {...common} type="date" autoComplete={AUTOCOMPLETE[slug]} />;
        }
        return <TextField key={slug} {...common} autoComplete={AUTOCOMPLETE[slug]} />;
      })}

      {questions.map((q) => {
        const key = `q:${q._id}`;
        const id = `${idPrefix}-q-${q._id}`;
        const testId = `question-${q._id}`;
        const value = form.answers[q._id] ?? "";
        if (q.type === "checkbox") {
          return (
            <CheckField
              key={q._id}
              id={id}
              testId={testId}
              label={q.label}
              checked={value === "true"}
              onChange={(c) => setAnswer(q._id, c ? "true" : "")}
              onBlur={() => onBlur(key)}
              required={q.required}
              error={errorFor(key)}
            />
          );
        }
        if (q.type === "dropdown" && Array.isArray(q.items)) {
          return (
            <SelectField
              key={q._id}
              id={id}
              testId={testId}
              label={q.label}
              value={value}
              onChange={(v) => setAnswer(q._id, v)}
              onBlur={() => onBlur(key)}
              options={q.items.map((item) => ({ value: item, label: item }))}
              error={errorFor(key)}
              required={q.required}
            />
          );
        }
        return (
          <TextField
            key={q._id}
            id={id}
            testId={testId}
            label={q.label}
            value={value}
            onChange={(v) => setAnswer(q._id, v)}
            onBlur={() => onBlur(key)}
            error={errorFor(key)}
            required={q.required}
          />
        );
      })}
    </div>
  );
}
