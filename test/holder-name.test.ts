import { describe, expect, it } from "vitest";
import { cleanHolder } from "../src/holder-name";

describe("cleanHolder", () => {
  it.each([
    ["CHINANET-BACKBONE - No.31,Jin-rong Street, CN", "CHINANET-BACKBONE"],
    ["XYZ - Acme Telecom Ltd", "Acme Telecom"],
    ["ASN-IBSNAZ Telecom Italia S.A.", "Telecom Italia"],
    ["KPN KPN B.V.", "KPN"],
    // The two rules only the build script's copy had.
    ["Telenor Norge AS", "Telenor Norge"],
    ["Some Network Name (Holding Group International)", "Some Network Name…"],
    ["", ""],
  ])("%s → %s", (raw, name) => expect(cleanHolder(raw)).toBe(name));
});
