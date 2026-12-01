import { describe, expect, it } from "vitest";
import {
  focusHolder,
  openedByTypedForm,
  shouldFocusCodeField,
} from "./typed-focus";

const element = (
  over: Partial<Parameters<typeof focusHolder>[0] & object>,
) => ({
  isBody: false,
  disabled: false,
  isConnected: true,
  ...over,
});

describe("what holds focus after a sheet closed", () => {
  it("nothing: no element, or the page body", () => {
    expect(focusHolder(null)).toBe("nothing");
    expect(focusHolder(element({ isBody: true }))).toBe("nothing");
  });

  it("unusable: a disabled button (the Find button of a cleared field), or an element that left the page", () => {
    expect(focusHolder(element({ disabled: true }))).toBe("unusable");
    expect(focusHolder(element({ isConnected: false }))).toBe("unusable");
  });

  it("something: any element a person can use", () => {
    expect(focusHolder(element({}))).toBe("something");
  });
});

describe("focus in the code field after a sheet the typed form opened", () => {
  it("goes there when focus fell to the body or to the disabled Find button", () => {
    expect(
      shouldFocusCodeField({ openedByTypedForm: true, holder: "nothing" }),
    ).toBe(true);
    expect(
      shouldFocusCodeField({ openedByTypedForm: true, holder: "unusable" }),
    ).toBe(true);
  });

  it("stays where it is when something usable holds it (Enter in the field gave it back to the field)", () => {
    expect(
      shouldFocusCodeField({ openedByTypedForm: true, holder: "something" }),
    ).toBe(false);
  });

  it("never moves for a sheet the camera, a reader or a tap opened", () => {
    expect(
      shouldFocusCodeField({ openedByTypedForm: false, holder: "nothing" }),
    ).toBe(false);
    expect(
      shouldFocusCodeField({ openedByTypedForm: false, holder: "unusable" }),
    ).toBe(false);
  });
});

describe("which sheets the typed form opened", () => {
  it("a sheet opened while a typed Find is answered", () => {
    expect(
      openedByTypedForm({
        fromForm: true,
        sheetWasOpen: false,
        chainOrigin: false,
      }),
    ).toBe(true);
  });

  it("a sheet that follows one the form opened keeps its origin (M32 chosen into M31)", () => {
    expect(
      openedByTypedForm({
        fromForm: false,
        sheetWasOpen: true,
        chainOrigin: true,
      }),
    ).toBe(true);
  });

  it("a sheet the camera opened is not the form's, and a closed chain is forgotten", () => {
    expect(
      openedByTypedForm({
        fromForm: false,
        sheetWasOpen: false,
        chainOrigin: true,
      }),
    ).toBe(false);
    expect(
      openedByTypedForm({
        fromForm: false,
        sheetWasOpen: true,
        chainOrigin: false,
      }),
    ).toBe(false);
  });
});
