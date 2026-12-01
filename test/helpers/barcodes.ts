/**
 * Made-up barcodes for the end-to-end specs (section 21, L5 of the Put away
 * contract): a valid EAN-13 or UPC-A with a correct check digit from random
 * digits, new for every call, so no two tests (and no two items) ever carry
 * the same number. Pure, with no imports: the specs reach it through
 * `e2e/support/data.ts`, and `test/barcode-maker.test.ts` holds it to Bindex's
 * own rule for what a retail number is.
 */

/**
 * The numbers the contract keeps for unit tests, the manual and the one camera
 * clip (flow 98 remembers 5012345678900 and no other spec may). Never made here.
 */
export const RESERVED_BARCODES: readonly string[] = [
  "5012345678900",
  "5012345678917",
  "5012345678924",
  "0012345678905",
  "012345678905",
];

/** The check digit of a GTIN body (the digits before it), by the GS1 rule: weights 3 and 1 from the right. */
export function gtinCheckDigit(body: string): string {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const fromRight = body.length - i;
    sum += Number(body[i]) * (fromRight % 2 === 1 ? 3 : 1);
  }
  return String((10 - (sum % 10)) % 10);
}

function digits(count: number, first: string): string {
  let out = first;
  while (out.length < count) out += String(Math.floor(Math.random() * 10));
  return out;
}

/** A source of numbers that remembers what it has made (one per worker is enough: a worker runs the specs one after another). */
export function createBarcodeMaker() {
  const made = new Set<string>(RESERVED_BARCODES);

  function unique(make: () => string): string {
    for (let tries = 0; tries < 1000; tries += 1) {
      const text = make();
      if (!made.has(text)) {
        made.add(text);
        return text;
      }
    }
    throw new Error("could not make an unused barcode");
  }

  return {
    /**
     * A made-up EAN-13. It starts with 2 to 9, so it is never also the
     * 13-digit form of a UPC-A.
     */
    ean13(): string {
      return unique(() => {
        const body = digits(12, String(2 + Math.floor(Math.random() * 8)));
        return body + gtinCheckDigit(body);
      });
    },
    /** A made-up UPC-A (12 digits). Its 13-digit camera form is "0" and the number; both are one barcode. */
    upcA(): string {
      return unique(() => {
        const body = digits(11, String(1 + Math.floor(Math.random() * 9)));
        return body + gtinCheckDigit(body);
      });
    },
  };
}
