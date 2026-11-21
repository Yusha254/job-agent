import { Injectable } from '@nestjs/common';

export interface RedactionResult {
  redactedText: string;
  mapping: Record<string, string>; // placeholder -> original
  redactionRan: boolean;
}

@Injectable()
export class RedactionService {
  /**
   * Redacts PII including emails, phone numbers, national IDs,
   * applicant name, and physical addresses from text before sending to LLM.
   */
  redact(text: string, applicantName?: string, additionalNames: string[] = []): RedactionResult {
    if (!text || typeof text !== 'string') {
      return { redactedText: text ?? '', mapping: {}, redactionRan: false };
    }

    const mapping: Record<string, string> = {};
    let counter = 0;
    let redacted = text;

    const createPlaceholder = (prefix: string, original: string): string => {
      for (const [ph, orig] of Object.entries(mapping)) {
        if (orig === original) {
          return ph;
        }
      }
      counter += 1;
      const placeholder = `[REDACTED_${prefix}_${counter}]`;
      mapping[placeholder] = original;
      return placeholder;
    };

    // 1. Email addresses (run first so names inside email prefixes aren't partially replaced)
    const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
    redacted = redacted.replace(emailRegex, (match) => createPlaceholder('EMAIL', match));

    // 2. Phone numbers
    const phoneRegex = /(?:\+?\d{1,4}[-.\s]?)?\(?\d{2,4}\)?[-.\s]?\d{3,4}[-.\s]?\d{3,4}\b/g;
    redacted = redacted.replace(phoneRegex, (match) => {
      const digitsOnly = match.replace(/\D/g, '');
      if (digitsOnly.length >= 8 && digitsOnly.length <= 15) {
        return createPlaceholder('PHONE', match);
      }
      return match;
    });

    // 3. Kenyan National ID / Passport / Tax PIN patterns
    const kraPinRegex = /\b[A-Z]\d{9}[A-Z]\b/g;
    redacted = redacted.replace(kraPinRegex, (match) => createPlaceholder('TAX_PIN', match));

    const idRegex = /\b(?:ID|National ID|ID No\.?|ID Number)[:\s]+(\d{6,10})\b/gi;
    redacted = redacted.replace(idRegex, (_full, idNum: string) => {
      const ph = createPlaceholder('NATIONAL_ID', idNum);
      return `ID: ${ph}`;
    });

    // 4. Postal / PO Box addresses
    const poBoxRegex = /\bP\.?O\.?\s*Box\s+\d+(?:-\d+)?(?:,\s*[A-Za-z\s]+)?/gi;
    redacted = redacted.replace(poBoxRegex, (match) => createPlaceholder('POSTAL', match));

    // 5. Redact applicant full name if provided
    if (applicantName && applicantName.trim().length > 1) {
      const parts = applicantName.trim().split(/\s+/).filter(Boolean);
      const escapedFull = applicantName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const fullNameRegex = new RegExp(`\\b${escapedFull}\\b`, 'gi');
      if (fullNameRegex.test(redacted)) {
        const ph = createPlaceholder('NAME', applicantName.trim());
        redacted = redacted.replace(fullNameRegex, ph);
      }
      // Redact individual name parts (first, last) if >= 3 letters
      for (const part of parts) {
        if (part.length >= 3) {
          const partRegex = new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
          if (partRegex.test(redacted)) {
            const ph = createPlaceholder('NAME_PART', part);
            redacted = redacted.replace(partRegex, ph);
          }
        }
      }
    }

    // 6. Redact additional third-party contact names
    for (const name of additionalNames) {
      if (name && name.trim().length >= 3) {
        const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const reg = new RegExp(`\\b${escaped}\\b`, 'gi');
        if (reg.test(redacted)) {
          const ph = createPlaceholder('NAME_CONTACT', name.trim());
          redacted = redacted.replace(reg, ph);
        }
      }
    }

    const redactionRan = Object.keys(mapping).length > 0;
    return { redactedText: redacted, mapping, redactionRan };
  }

  /**
   * Restores redacted values back into text.
   */
  restore(redactedText: string, mapping: Record<string, string>): string {
    if (!redactedText || !mapping || Object.keys(mapping).length === 0) {
      return redactedText;
    }
    let restored = redactedText;
    // Replace longest placeholders first to avoid partial placeholder collision
    const sortedPlaceholders = Object.keys(mapping).sort((a, b) => b.length - a.length);
    for (const placeholder of sortedPlaceholders) {
      restored = restored.replaceAll(placeholder, mapping[placeholder]);
    }
    return restored;
  }

  /**
   * Recursively redacts strings inside an arbitrary JSON-compatible object.
   */
  redactObject<T>(obj: T, applicantName?: string, additionalNames: string[] = []): { redacted: T; mapping: Record<string, string>; redactionRan: boolean } {
    const combinedMapping: Record<string, string> = {};
    let ran = false;

    const traverse = (item: unknown): unknown => {
      if (typeof item === 'string') {
        const { redactedText, mapping, redactionRan } = this.redact(item, applicantName, additionalNames);
        if (redactionRan) {
          ran = true;
          Object.assign(combinedMapping, mapping);
        }
        return redactedText;
      }
      if (Array.isArray(item)) {
        return item.map(traverse);
      }
      if (item !== null && typeof item === 'object') {
        const res: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(item as Record<string, unknown>)) {
          res[key] = traverse(value);
        }
        return res;
      }
      return item;
    };

    const redacted = traverse(obj) as T;
    return { redacted, mapping: combinedMapping, redactionRan: ran };
  }
}
