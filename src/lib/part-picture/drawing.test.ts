import { describe, expect, it } from "vitest";
import { type PartDrawing, partDrawing, todayDrawing } from "./drawing";
import {
  GOLDEN_KINDS,
  GOLDEN_MATERIALS,
  GOLDEN_NAMES,
  GOLDEN_SPECS,
} from "./golden-corpus";
import { PICTURE_TYPES } from "./picture-drawing";

type Row = {
  name: string;
  spec?: string | null;
  material?: string | null;
  kind?: string | null;
  /** [type, thread, length, outerDiameter, material], or null for no picture. */
  draws: [string, string, number | null, number | null, string] | null;
  why: string;
};

const row = (
  name: string,
  spec: string | null,
  material: string | null,
  draws: Row["draws"],
  why: string,
  kind: string | null = "part",
): Row => ({ name, spec, material, kind, draws, why });

const ROWS: Row[] = [
  // --- button head -------------------------------------------------------------
  row(
    "BHCS Machine Screw",
    "M4×10",
    "Carbon Steel",
    ["bhcs", "M4", 10, null, "steel"],
    "the owner's bag",
  ),
  row(
    "BHCS Machine Screw",
    "M3x8",
    null,
    ["bhcs", "M3", 8, null, "steel"],
    "x as a sign, no material",
  ),
  row(
    "Button Head Screw",
    "M3×12",
    "Steel",
    ["bhcs", "M3", 12, null, "steel"],
    "demo item",
  ),
  row(
    "Button head cap screw",
    "M5×16",
    "Stainless Steel A2",
    ["bhcs", "M5", 16, null, "steel"],
    "stainless is a metal",
  ),
  row(
    "Hex Socket Button Head Screw",
    "M6 x 20",
    "Black Oxide Steel",
    ["bhcs", "M6", 20, null, "black"],
    "black oxide",
  ),
  row(
    "Button Head Socket Cap Screw",
    "M3×6",
    "Steel",
    ["bhcs", "M3", 6, null, "steel"],
    "the button phrase wins over socket cap",
  ),
  row(
    "ISO 7380 Button Head Screw",
    "M8×25",
    "12.9 Alloy Steel",
    ["bhcs", "M8", 25, null, "steel"],
    "a grade is not a material word",
  ),
  row(
    "Black BHCS Screw",
    "M3×8",
    "Steel",
    ["bhcs", "M3", 8, null, "black"],
    "black in the name",
  ),
  row(
    "BHCS Machine Screw",
    "M2.5×6mm",
    "Steel",
    ["bhcs", "M2.5", 6, null, "steel"],
    "mm after the size",
  ),
  row(
    "BHCS Machine Screw",
    "M3",
    "Steel",
    ["bhcs", "M3", 9, null, "steel"],
    "no length: three diameters",
  ),
  row(
    "BHCS Machine Screw",
    "M10",
    "Steel",
    ["bhcs", "M10", 30, null, "steel"],
    "no length: three diameters",
  ),
  row(
    "BHCS Machine Screw",
    "M3×8.25",
    "Steel",
    ["bhcs", "M3", 8.5, null, "steel"],
    "length rounded to half a mm",
  ),
  row("BHCS", "M3×8", null, ["bhcs", "M3", 8, null, "steel"], "the word alone"),
  // --- socket head -------------------------------------------------------------
  row(
    "Socket Head Cap Screw",
    "M3×8",
    "Black Oxide Steel",
    ["shcs", "M3", 8, null, "black"],
    "black oxide steel",
  ),
  row(
    "Socket cap screw",
    "M3×23",
    "Steel",
    ["shcs", "M3", 23, null, "steel"],
    "demo item",
  ),
  row(
    "SHCS",
    "M4×12",
    "Zinc Plated Steel",
    ["shcs", "M4", 12, null, "steel"],
    "zinc is plain steel",
  ),
  row(
    "Allen Socket Head Screw",
    "M5×30",
    "Steel",
    ["shcs", "M5", 30, null, "steel"],
    "allen is a neutral word",
  ),
  row(
    "Cap Screw",
    "M8×40",
    "Alloy Steel",
    ["shcs", "M8", 40, null, "steel"],
    "cap screw",
  ),
  row(
    "Hex Socket Head Cap Screw",
    "M10×100",
    "Steel",
    ["shcs", "M10", 100, null, "steel"],
    "the longest length drawn",
  ),
  row(
    "Socket Head Cap Screw",
    "M2×5",
    "Brass",
    ["shcs", "M2", 5, null, "brass"],
    "brass screw",
  ),
  // --- flat head ---------------------------------------------------------------
  row(
    "FHCS Machine Screw",
    "M3×10",
    "Steel",
    ["fhcs", "M3", 10, null, "steel"],
    "the word FHCS",
  ),
  row(
    "Flat Head Cap Screw",
    "M4×16",
    "Steel",
    ["fhcs", "M4", 16, null, "steel"],
    "flat head",
  ),
  row(
    "Countersunk Screw",
    "M5×20",
    "Stainless Steel",
    ["fhcs", "M5", 20, null, "steel"],
    "countersunk",
  ),
  row(
    "CSK Machine Screw",
    "M6×25",
    "Black Zinc",
    ["fhcs", "M6", 25, null, "black"],
    "CSK, black zinc",
  ),
  row(
    "Hex Socket Countersunk Head Screw",
    "M3×8",
    "Steel",
    ["fhcs", "M3", 8, null, "steel"],
    "long name",
  ),
  // --- nut ---------------------------------------------------------------------
  row(
    "Hex Nut",
    "M3",
    "Steel",
    ["nut", "M3", null, null, "steel"],
    "demo item",
  ),
  row(
    "Hex Nut",
    "M3",
    "Brass",
    ["nut", "M3", null, null, "brass"],
    "brass nut",
  ),
  row("Hex Nut", "M5", null, ["nut", "M5", null, null, "steel"], "no material"),
  row(
    "Hexagon Nut",
    "M8",
    "Carbon Steel",
    ["nut", "M8", null, null, "steel"],
    "hexagon",
  ),
  row(
    "Nut",
    "M4",
    "Steel",
    ["nut", "M4", null, null, "steel"],
    "a bare nut is a hex nut",
  ),
  row(
    "M3 Hex Nut",
    null,
    "Steel",
    ["nut", "M3", null, null, "steel"],
    "thread in the name when the spec is empty",
  ),
  row(
    "Hex Nut",
    "m2.5",
    "Black Oxide",
    ["nut", "M2.5", null, null, "black"],
    "lower case",
  ),
  // --- washer ------------------------------------------------------------------
  row(
    "Flat Washer",
    "M5",
    "Steel",
    ["washer", "M5", null, null, "steel"],
    "from the brief",
  ),
  row(
    "Washer",
    "M3",
    "Steel",
    ["washer", "M3", null, null, "steel"],
    "demo item",
  ),
  row(
    "Plain Washer",
    "M6",
    "Stainless Steel",
    ["washer", "M6", null, null, "steel"],
    "plain washer",
  ),
  row(
    "Washer",
    "M10",
    null,
    ["washer", "M10", null, null, "steel"],
    "no material",
  ),
  row(
    "Flat Washer",
    "M4",
    "Black Oxide",
    ["washer", "M4", null, null, "black"],
    "black washer",
  ),
  // --- heat-set insert ---------------------------------------------------------
  row(
    "Round Threaded Brass Heat-Insert Nut",
    "M3×5×4",
    "Brass",
    ["insert", "M3", 4, 5, "brass"],
    "the owner's bag",
  ),
  row(
    "Heat-Insert Nut",
    "M3×5×4",
    "Brass",
    ["insert", "M3", 4, 5, "brass"],
    "from the brief",
  ),
  row(
    "Heat-set insert",
    "M3×5×4",
    "Brass",
    ["insert", "M3", 4, 5, "brass"],
    "demo item",
  ),
  row(
    "Heat-set insert",
    "M2×3.5×4",
    "Brass",
    ["insert", "M2", 4, 3.5, "brass"],
    "demo item, thread M2",
  ),
  row(
    "Threaded Insert",
    "M4×6×8",
    "Brass",
    ["insert", "M4", 8, 6, "brass"],
    "threaded insert",
  ),
  row(
    "Heat Set Insert",
    "M3",
    "Brass",
    ["insert", "M3", 5, 4.6, "brass"],
    "thread only: typical diameter and length",
  ),
  row(
    "Insert Nut",
    "M5",
    null,
    ["insert", "M5", 8, 7.1, "steel"],
    "no material is plain steel",
  ),
  row(
    "Heat-Insert Nut Brass",
    "M3x5x4",
    null,
    ["insert", "M3", 4, 5, "brass"],
    "brass in the name",
  ),
  row(
    "Heat-set insert",
    "M3×5.7×4",
    "Brass",
    ["insert", "M3", 4, 5.7, "brass"],
    "outside diameter on a tenth",
  ),
  // --- found by the verifiers: standard numbers, hex bolts, sizes in the name, plurals, pitches ---
  row(
    "Nut DIN 985",
    "M3",
    "Steel",
    ["nylocnut", "M3", null, null, "steel"],
    "DIN 985 is a nyloc nut: the nylon-insert nut is drawn",
  ),
  row("Nut DIN 1587", "M4", "Steel", null, "DIN 1587 is an acorn nut"),
  row("Nut DIN 562", "M4", "Steel", null, "DIN 562 is a square nut"),
  row("Nut DIN 439", "M4", "Steel", null, "DIN 439 is a thin nut"),
  row("Nut DIN 6923", "M5", "Steel", null, "DIN 6923 is a flange nut"),
  row("Nut ISO 4033", "M5", "Steel", null, "ISO 4033 is the high nut"),
  row("Washer DIN 127", "M4", "Steel", null, "DIN 127 is a spring washer"),
  row("Washer DIN 6798", "M4", "Steel", null, "DIN 6798 is a serrated washer"),
  row("Washer DIN 9021", "M4", "Steel", null, "DIN 9021 is a large washer"),
  row(
    "Cap Screw DIN 933",
    "M6\u00d720",
    "Steel",
    null,
    "DIN 933 is a hex bolt",
  ),
  row(
    "Cap Screw ISO 4017",
    "M6\u00d720",
    "Steel",
    null,
    "ISO 4017 is a hex bolt",
  ),
  row(
    "Cap Screw DIN 7984",
    "M6\u00d720",
    "Steel",
    null,
    "DIN 7984 is a low head",
  ),
  row(
    "Cap Screw ISO 7379",
    "M6\u00d720",
    "Steel",
    null,
    "ISO 7379 is a shoulder screw",
  ),
  row(
    "Cap Screw 933",
    "M6\u00d720",
    "Steel",
    null,
    "a bare number is not a grade",
  ),
  row(
    "Heat-set insert DIN 912",
    "M3\u00d75\u00d74",
    "Steel",
    null,
    "an insert follows no standard",
  ),
  row(
    "ISO 7380-2 Button Head Screw",
    "M5\u00d710",
    "Steel",
    null,
    "the flanged one",
  ),
  row(
    "ISO 4762 Button Head Screw",
    "M5\u00d710",
    "Steel",
    null,
    "the number of another head",
  ),
  row("Hex Head Cap Screw", "M6\u00d720", "Steel", null, "a hex head bolt"),
  row("Hex Cap Screw", "M6\u00d720", "Steel", null, "a hex head bolt"),
  row("Cap Screw Hex Head", "M6\u00d720", "Steel", null, "a hex head bolt"),
  row(
    "Hex Head Cap Screw ISO 4017",
    "M6\u00d720",
    "Steel",
    null,
    "a hex head bolt",
  ),
  row("Hex Bolt", "M6\u00d720", "Steel", null, "a hex head bolt"),
  row("Allen Head", "M5", "Steel", null, "no screw word"),
  row("Socket Head", "M5\u00d720", "Steel", null, "no screw word"),
  row("Button Head", "M5\u00d720", "Steel", null, "no screw word"),
  // A bare "button" or "flat" beside a screw word names the head: these were
  // once drawn as socket head cap screws.
  row(
    "Button Socket Cap Screw",
    "M3\u00d78",
    "Steel",
    ["bhcs", "M3", 8, null, "steel"],
    "button, no head word",
  ),
  row(
    "Button Cap Screw",
    "M4\u00d710",
    null,
    ["bhcs", "M4", 10, null, "steel"],
    "button cap screw",
  ),
  row(
    "Flat Socket Cap Screw",
    "M3\u00d712",
    "Black Oxide",
    ["fhcs", "M3", 12, null, "black"],
    "flat, no head word",
  ),
  row(
    "Flat Cap Screw",
    "M5\u00d716",
    "Steel",
    ["fhcs", "M5", 16, null, "steel"],
    "flat cap screw",
  ),
  row("Button Flat Cap Screw", "M3\u00d78", "Steel", null, "two heads named"),
  row("Button Cell Battery", "LR44", null, null, "not a screw"),
  row(
    "FHCS Machine Screw",
    "M3\u00d712",
    null,
    ["fhcs", "M3", 12, null, "steel"],
    "the owner's list",
  ),
  row(
    "SHCS Machine Screw",
    "M3\u00d712",
    null,
    ["shcs", "M3", 12, null, "steel"],
    "the owner's list",
  ),
  row(
    "BHCS Machine Screw",
    "M3\u00d712",
    null,
    ["bhcs", "M3", 12, null, "steel"],
    "the owner's list",
  ),
  row("Flat Head", "M5\u00d720", "Steel", null, "no screw word"),
  row("M3 and M4 Hex Nut", null, "Steel", null, "two threads in the name"),
  row("Hex Nut", "M3", "Copper", null, "a coloured metal is not drawn"),
  row(
    "Socket Head Cap Screw DIN 912",
    "M5\u00d710",
    "Steel",
    ["shcs", "M5", 10, null, "steel"],
    "DIN 912 is the socket head",
  ),
  row(
    "Hex Socket Head Cap Screw DIN912",
    "M5\u00d710",
    "Steel",
    ["shcs", "M5", 10, null, "steel"],
    "a standard number glued to DIN",
  ),
  row(
    "Socket Head Cap Screw ISO 4762",
    "M5\u00d710",
    "Steel",
    ["shcs", "M5", 10, null, "steel"],
    "ISO 4762",
  ),
  row(
    "Hex Nut DIN 934",
    "M5",
    "Steel",
    ["nut", "M5", null, null, "steel"],
    "DIN 934",
  ),
  row(
    "Hex Nut DIN EN ISO 4032",
    "M5",
    "Steel",
    ["nut", "M5", null, null, "steel"],
    "a run of reference words",
  ),
  row(
    "Flat Washer ISO 7089",
    "M5",
    "Steel",
    ["washer", "M5", null, null, "steel"],
    "ISO 7089",
  ),
  row(
    "Flat Washer DIN 125",
    "M5",
    "Steel",
    ["washer", "M5", null, null, "steel"],
    "DIN 125",
  ),
  row(
    "Countersunk Screw DIN 7991",
    "M5\u00d716",
    "Steel",
    ["fhcs", "M5", 16, null, "steel"],
    "DIN 7991",
  ),
  row(
    "ISO 7380-1 Button Head Screw",
    "M5\u00d710",
    "Steel",
    ["bhcs", "M5", 10, null, "steel"],
    "the part number after 7380",
  ),
  row(
    "Allen Head Bolt",
    "M5\u00d720",
    "Steel",
    ["shcs", "M5", 20, null, "steel"],
    "allen head with a bolt word",
  ),
  row(
    "Socket Head Cap Screw M3x20",
    null,
    "Steel",
    ["shcs", "M3", 20, null, "steel"],
    "length from the name",
  ),
  row(
    "M3 x 8 Socket Head Cap Screws (100 pcs)",
    "",
    "Steel",
    ["shcs", "M3", 8, null, "steel"],
    "size words and a pack count",
  ),
  row(
    "Heat set inserts M3x5x4",
    null,
    "Brass",
    ["insert", "M3", 4, 5, "brass"],
    "insert size from the name, plural",
  ),
  row(
    "Socket Head Cap Screw M3x20",
    "M3\u00d78",
    "Steel",
    ["shcs", "M3", 8, null, "steel"],
    "the spec wins over the name",
  ),
  row(
    "Heat Set Inserts",
    "M3",
    "Brass",
    ["insert", "M3", 5, 4.6, "brass"],
    "plural",
  ),
  row(
    "Threaded Inserts",
    "M4",
    "Brass",
    ["insert", "M4", 6, 6, "brass"],
    "plural",
  ),
  row(
    "Cap Screws Black",
    "M4\u00d710",
    "Steel",
    ["shcs", "M4", 10, null, "black"],
    "plural, black in the name",
  ),
  row(
    "BHCS Machine Screw",
    "M3-0.5 x 8",
    "Steel",
    ["bhcs", "M3", 8, null, "steel"],
    "coarse pitch after the thread",
  ),
  row(
    "BHCS Machine Screw",
    "M3x0.5x8",
    "Steel",
    ["bhcs", "M3", 8, null, "steel"],
    "coarse pitch as the first number",
  ),
  row(
    "Hex Nut",
    "M3\u00d70.5",
    "Steel",
    ["nut", "M3", null, null, "steel"],
    "a nut with its pitch",
  ),
  row(
    "Hex Nut",
    "M3-0.5",
    "Steel",
    ["nut", "M3", null, null, "steel"],
    "a nut with its pitch",
  ),
  row(
    "Heat-set insert",
    "M3 x D5 x L4",
    "Brass",
    ["insert", "M3", 4, 5, "brass"],
    "D and L prefixes",
  ),
  row("Hex Nut", "M3", "Metal", ["nut", "M3", null, null, "steel"], "metal"),
  row(
    "Hex Nut",
    "M3",
    "Grade 12.9",
    ["nut", "M3", null, null, "steel"],
    "a grade",
  ),
  row(
    "Hex Nut",
    "M3",
    "Class 12.9",
    ["nut", "M3", null, null, "steel"],
    "a class",
  ),
  row(
    "Hex Nut",
    "M3",
    "SS304",
    ["nut", "M3", null, null, "steel"],
    "stainless grade",
  ),
  row(
    "Hex Nut",
    "M3",
    "Aluminium",
    ["nut", "M3", null, null, "steel"],
    "a grey metal is plain steel (decision 4)",
  ),
  row(
    "BHCS Machine Screw",
    "M3\u00d78",
    "Titanium",
    ["bhcs", "M3", 8, null, "steel"],
    "a grey metal is plain steel (decision 4)",
  ),
  // --- names that give nothing -------------------------------------------------
  row(
    "Nyloc Nut",
    "M3",
    "Steel",
    ["nylocnut", "M3", null, null, "steel"],
    "a nylon-insert lock nut is drawn",
  ),
  row(
    "Nylon Lock Nut",
    "M4",
    "Steel",
    ["nylocnut", "M4", null, null, "steel"],
    "a nylon-insert lock nut is drawn",
  ),
  row("Flange Nut", "M5", "Steel", null, "flange nut"),
  row("Wing Nut", "M4", "Steel", null, "wing nut"),
  row(
    "Square Nut",
    "M3",
    "Steel",
    ["squarenut", "M3", null, null, "steel"],
    "a square nut is drawn since the newer types",
  ),
  row("T Nut", "M5", "Steel", null, "T nut"),
  row("T-Slot Nut", "M5", "Steel", null, "T-slot nut"),
  row("Thin Hex Nut", "M3", "Steel", null, "thin nut is not ISO 4032"),
  row("Cap Nut", "M4", "Steel", null, "acorn nut"),
  row("Spring Washer", "M3", "Steel", null, "spring washer"),
  row("Lock Washer", "M4", "Steel", null, "lock washer"),
  row("Split Washer", "M4", "Steel", null, "split washer"),
  row("Star Washer", "M4", "Steel", null, "star washer"),
  row("Fender Washer", "M5", "Steel", null, "fender washer"),
  row("Nylon Washer", "M5", "Nylon", null, "not a metal"),
  row("Grub Screw", "M3×5", "Steel", null, "grub screw"),
  row("Set Screw", "M4×6", "Steel", null, "set screw"),
  row("Socket Set Screw", "M4×6", "Steel", null, "set screw with a socket"),
  row("Self Tapping Screw", "M3×10", "Steel", null, "no type word"),
  row("Machine Screw", "M4×10", "Steel", null, "a screw of no named head"),
  row(
    "Phillips Flat Head Screw",
    "M3×10",
    "Steel",
    null,
    "phillips is not a hex socket",
  ),
  row("Wood Screw", "M4×30", "Steel", null, "wood screw"),
  row("Flange Button Head Screw", "M5×10", "Steel", null, "flanged"),
  row("Deburring Tool", null, null, null, "a tool"),
  row("Kapton Tape", null, null, null, "tape"),
  row("Compression Spring", null, "Steel", null, "a spring"),
  row("Ball Bearing", "608-2RS", "Steel", null, "a bearing"),
  row("Stepper Driver TMC2209", null, null, null, "a board"),
  row(
    "Hex nut driver",
    "M5",
    "Steel",
    null,
    "a tool whose name has hex nut in it",
  ),
  row("Hex Nut", "M30", "Steel", null, "thread outside the tables"),
  row(
    "BHCS Machine Screw",
    "M7×10",
    "Steel",
    null,
    "from the brief: a screw whose spec is M7×10",
  ),
  row("Hex Nut", "M12", "Steel", null, "M12 is outside the tables"),
  row("Hex Nut", "608-2RS", "Steel", null, "a spec that is not a thread"),
  row("Hex Nut", "1/4-20", "Steel", null, "an inch thread"),
  row("Hex Nut", null, "Steel", null, "no size at all"),
  row("Hex Nut", "", "Steel", null, "a blank size"),
  row(
    "BHCS Machine Screw",
    "M3×8×4",
    "Steel",
    null,
    "three numbers on a screw, none a pitch",
  ),
  row(
    "BHCS Machine Screw",
    "M3×0.6×8",
    "Steel",
    null,
    "0.6 is not the pitch of M3",
  ),
  row(
    "BHCS Machine Screw",
    "M3×1",
    "Steel",
    null,
    "shorter than the shortest drawn",
  ),
  row(
    "BHCS Machine Screw",
    "M3×200",
    "Steel",
    null,
    "longer than the longest drawn",
  ),
  row("Hex Nut", "M3×8", "Steel", null, "a nut has no length"),
  row(
    "Heat-set insert",
    "M3×5",
    "Brass",
    null,
    "two numbers on an insert: diameter or length?",
  ),
  row(
    "Heat-set insert",
    "M3×20×4",
    "Brass",
    null,
    "outside diameter far too big",
  ),
  row("Heat-set insert", "M3×5×60", "Brass", null, "length too long"),
  row("Hex Nut", "M3", "Nylon", null, "not a metal"),
  row("Black Brass Hex Nut", "M3", "Steel", null, "two finishes at once"),
  row(
    "Button Head Flat Head Screw",
    "M3×8",
    "Steel",
    null,
    "two heads at once",
  ),
  row("Hex Nut and Washer", "M3", "Steel", null, "two parts"),
  row("Hex Washer Head Screw", "M5×16", "Steel", null, "washer head"),
  row("", "M3", "Steel", null, "no name"),
  row(
    "Hex Nut",
    "M3",
    "Steel",
    null,
    "a tool kind never has a picture",
    "tool",
  ),
  row(
    "BHCS Machine Screw",
    "M3×8",
    "Steel",
    null,
    "a tool kind never has a picture",
    "tool",
  ),
];

const NEW_ROWS: Record<string, [string, string, string | null, string][]> = {
  dowel: [
    ["D3 Dowel Pin", "3×6 mm", "Stainless Steel", "dowel null 6 3 steel"],
    ["D3 Dowel Pin", "3×25 mm", "Stainless Steel", "dowel null 25 3 steel"],
    ["D3 Dowel Pin", "3×50 mm", "Stainless Steel", "dowel null 50 3 steel"],
    ["D5 Dowel Pin", "5×10 mm", "Stainless Steel", "dowel null 10 5 steel"],
    ["D5 Dowel Pin", "5×50 mm", "Stainless Steel", "dowel null 50 5 steel"],
    ["Dowel Pins", "3x20mm", "304", "dowel null 20 3 steel"],
    ["Parallel pin ISO 2338", "6 x 30", "A2", "dowel null 30 6 steel"],
    ["Dowel pin DIN 6325", "4×12", "Hardened steel", "dowel null 12 4 steel"],
    ["Stainless Dowel Pin", "Ø3×10", null, "dowel null 10 3 steel"],
    ["D3 Dowel Pin 3x16", "", "Stainless", "dowel null 16 3 steel"],
    ["Locating dowel pin", "2×3", "Steel", "dowel null 3 2 steel"],
    ["Dowel Pin", "2×50", "Steel", "dowel null 50 2 steel"],
    ["Dowel Pin", "3×10", "Black oxide", "dowel null 10 3 black"],
    ["Dowel Pin", "Ø3×10", null, "null"],
    ["Dowel Pins", "8×40", null, "null"],
    ["Dowel Pin", "3×10", "Black", "null"],
    ["D3 Dowel Pin", "5×10 mm", "Stainless", "null"],
    ["Dowel Pin", "3 mm", "Stainless", "null"],
    ["Dowel Pin", "3.2×10", "Stainless", "null"],
    ["Dowel Pin", "2×60", "Steel", "null"],
    ["Dowel Pin", "2×100", "Steel", "null"],
    ["Spring Pin", "3×10", "Steel", "null"],
    ["Roll Pin Dowel", "3×10", "Steel", "null"],
    ["Dowel Screw", "6×40", "Steel", "null"],
    ["Wooden Dowel Pin", "8×30", null, "null"],
    ["Taper Pin", "3×20", "Steel", "null"],
    ["Dowel Pin ISO 8735", "6×20", "Steel", "null"],
    ["Grooved dowel pin", "3×10", "Steel", "null"],
    ["M3 x 10 Dowel Pin", "", "Steel", "null"],
    ["Dowel pin puller", "", null, "null"],
    ["D3 Dowel Pin", "3×10 mm", "Nylon", "null"],
    ["Dowel Pin", "5×4", "Steel", "null"],
    ['Dowel Pin 1/8" x 1"', "", "Steel", "null"],
    ["Dowel Pin", "3×10×2", "Steel", "null"],
  ],
  magnet: [
    ["Round Magnet", "5×3 mm", "Neodymium N52", "magnet null 3 5 steel"],
    ["Round Magnet", "6×3 mm", "Neodymium N52", "magnet null 3 6 steel"],
    ["Round Magnet", "10×3 mm", "Neodymium N52", "magnet null 3 10 steel"],
    ["Round Magnet", "20×3 mm", "Neodymium N52", "magnet null 3 20 steel"],
    ["Round Magnet", "25×3 mm", "Neodymium N52", "magnet null 3 25 steel"],
    ["Disc magnet", "6×3 mm", "N52", "magnet null 3 6 steel"],
    ["Neodymium Disc Magnets", "D10x3", null, "magnet null 3 10 steel"],
    ["Round Magnet", "10*3mm", "NdFeB nickel plated", "magnet null 3 10 steel"],
    [
      "Super Strong Round Neodymium Magnet 10x3mm",
      "",
      null,
      "magnet null 3 10 steel",
    ],
    ["Disk Magnet N42", "12.7×3.2", null, "magnet null 3.2 12.7 steel"],
    ["D10x3 Neodymium Round Magnet", "", null, "magnet null 3 10 steel"],
    ["Round Magnet", "20×5", null, "null"],
    ["Round Magnet", "10×3 mm", "Nickel plated", "null"],
    ['Neodymium Magnet Disk N42 D1/2" x 1/8"', "", null, "null"],
    ["Round Magnet 5x3 (CA904)", "", "N52", "null"],
    ["D12 Round Neodymium Magnet 10x3", "", null, "null"],
    ["Magnet", "10×3 mm", "N52", "null"],
    ["Ring Magnet", "10×5×3", "N52", "null"],
    ["Disc Countersunk Hole Magnet", "10×3", "N35", "null"],
    ["Round Magnetic Sticker", "20×1", null, "null"],
    ["Round Magnet", "10×3 mm", "Ferrite", "null"],
    ["Rectangular Magnet", "20×10×2", "N35", "null"],
    ["Round Magnet", "5×10 mm", "N52", "null"],
    ["Round Magnet with screw", "16×5", null, "null"],
    ["Round Magnet", "10×3 mm", "Black epoxy", "null"],
    ["Round Magnet", "10 mm", "N52", "null"],
    ["Round Steel Magnet", "10×3", "N52", "null"],
  ],
  tapping: [
    ["Self Tapping Screw", "BT3×8", null, "btbhcs null 8 3 steel"],
    ["Self Tapping Screw", "BT3×10", null, "btbhcs null 10 3 steel"],
    ["Self Tapping Screw", "BT3×12", null, "btbhcs null 12 3 steel"],
    ["BHCS Self Tapping Screw", "BT3×8", null, "btbhcs null 8 3 steel"],
    ["BHCS Self Tapping Screw", "BT3×8", "Black", "btbhcs null 8 3 black"],
    ["BHCS Self Tapping Screw", "BT3×10", "Black", "btbhcs null 10 3 black"],
    [
      "SHCS Self Tapping Screw",
      "BT3×12",
      "Black zinc nickel",
      "btshcs null 12 3 black",
    ],
    ["BT3x8 BHCS Self Tapping Screw", "", null, "btbhcs null 8 3 steel"],
    [
      "Button Head Self-Tapping Screw",
      "BT2.5×6",
      null,
      "btbhcs null 6 2.5 steel",
    ],
    [
      "Socket Head Cap Self Tapping Screws",
      "BT2×5",
      null,
      "btshcs null 5 2 steel",
    ],
    ["Socket Cap Self Tapping Screw", "BT3×25", null, "btshcs null 25 3 steel"],
    [
      "Hex Socket Button Self Tapping Screw",
      "BT3×8",
      null,
      "btbhcs null 8 3 steel",
    ],
    ["Hex Head Cap Self Tapping Screw", "BT3×8", null, "null"],
    ["Hex Cap Self Tapping Screw", "BT3×10", null, "null"],
    ["Self Tapping Screw Cap", "BT3×8", null, "null"],
    ["Cap Self Tapping Screw", "BT3×8", null, "null"],
    ["Self Tapping Screw (20PCS) - AA901", "BT3×8", null, "null"],
    ["Pan Head Self Tapping Screw", "BT3×8", null, "null"],
    ["Self Tapping Screw", "M3×10", "Steel", "null"],
    ["Phillips Self Tapping Screw", "2.9×13", null, "null"],
    ["BHCS Self Tapping Screw", "BT4×10", null, "null"],
    ["BHCS Self Tapping Screw", "BT3×30", null, "null"],
    ["Self Tapping Sheet Metal Screw", "ST3.5×13", null, "null"],
    ["Self Tapping Screw for Metal", "BT3×8", null, "null"],
    ["Self Tapping Screw for Metallic", "BT3×8", null, "null"],
    ["BHCS Self Tapping Screw for Metal", "BT3×8", null, "null"],
    ["Metal Self Tapping Screw", "BT3×8", null, "btbhcs null 8 3 steel"],
    ["Self Tapping Screw for Plastic", "BT3×8", null, "btbhcs null 8 3 steel"],
    ["BHCS SHCS Self Tapping Screw", "BT3×8", null, "null"],
    ["BHCS Self Tapping Screw", "BT3×8", "Brass", "null"],
    ["Countersunk Self Tapping Screw", "BT3×10", null, "null"],
  ],
  plunger: [
    ["Smooth Ball Spring Plunger", "2×3 mm", null, "plunger null 3 2 steel"],
    ["Smooth Ball Spring Plunger", "3×4 mm", null, "plunger null 4 3 steel"],
    ["Smooth Ball Spring Plunger", "4×5 mm", null, "plunger null 5 4 steel"],
    [
      "Smooth Ball Spring Plunger",
      "5×6 mm",
      "304 Stainless",
      "plunger null 6 5 steel",
    ],
    [
      "Ball spring plunger smooth body",
      "3×4",
      "Stainless steel",
      "plunger null 4 3 steel",
    ],
    ["Press-Fit Ball Plunger", "4×5", null, "plunger null 5 4 steel"],
    [
      "Push fit spring loaded ball plunger",
      "3x4mm",
      "A2",
      "plunger null 4 3 steel",
    ],
    ["Non-threaded ball plunger", "5×6", null, "plunger null 6 5 steel"],
    ["Smooth Ball Spring Plunger 3x4", "", null, "plunger null 4 3 steel"],
    ["Smooth Ball Spring Plunger", "6×7 mm", null, "null"],
    ["Ball Spring Plunger", "3×4", null, "null"],
    ["Threaded Ball Plunger", "M5×12", null, "null"],
    ["Smooth threaded ball plunger", "3×4", null, "null"],
    ["Spring Plunger with slot", "M6", null, "null"],
    ["Indexing Plunger", "8×20", null, "null"],
    ["Smooth Ball Spring Plunger", "3×4 mm", "Brass", "null"],
    ["Compression Spring", "3×10", "Steel", "null"],
    ["Smooth Ball Spring Plunger, long version", "4×9", null, "null"],
    ["Smooth Ball Plunger POM ball", "3×4", null, "null"],
  ],
  washerdim: [
    ["Flat Washer", "M3×6×0.5", "Carbon Steel", "washerdim M3 0.5 6 steel"],
    ["Flat Washer", "M2×5×0.5", "Carbon steel", "washerdim M2 0.5 5 steel"],
    ["Flat Washer", "M2.5×5×0.5", null, "washerdim M2.5 0.5 5 steel"],
    ["Flat Washer", "M6×12×1.6", null, "washerdim M6 1.6 12 steel"],
    ["Washer", "M3x7x0.5", "Stainless A2", "washerdim M3 0.5 7 steel"],
    ["Plain Washer", "M10×30×2.5", "Black", "washerdim M10 2.5 30 black"],
    ["Flat Washer", "M3-0.5×6×0.5", null, "washerdim M3 0.5 6 steel"],
    ["Flat Washer M3x6x0.5", "", null, "washerdim M3 0.5 6 steel"],
    ["Flat Washer", "M3×4.8×0.5", null, "washerdim M3 0.5 4.8 steel"],
    ["Flat Washer", "M3×9.6×1", null, "washerdim M3 1 9.6 steel"],
    ["Flat Washer", "M3", "Carbon Steel", "washer M3 null null steel"],
    ["Flat Washer", "M3×5×4", null, "null"],
    ["Flat Washer", "M3 x D5 x L4", null, "null"],
    ["Flat Washer", "M3×6", null, "null"],
    ["Flat Washer", "M3×20×0.5", null, "null"],
    ["Flat Washer", "M3×3.5×0.5", null, "null"],
    ["Flat Washer", "M3×4.7×0.5", null, "null"],
    ["Flat Washer", "M3×6×1.1", null, "null"],
    ["Spring Washer", "M3×6×0.8", null, "null"],
    ["Washer DIN 433", "M3×6×0.5", null, "null"],
    ["Fender Washer", "M5×20×1.2", null, "null"],
    ["Flat Washer", "3.2×7×0.5", null, "null"],
  ],
  squarenut: [
    ["Square Nut", "M3", "Carbon Steel", "squarenut M3 null null steel"],
    ["Square Nut", "M2", null, "squarenut M2 null null steel"],
    ["Square Nut", "M5", "Black", "squarenut M5 null null black"],
    ["Square Nuts", "M4", "Stainless A2", "squarenut M4 null null steel"],
    ["M3 Square Nut", "", null, "squarenut M3 null null steel"],
    ["Square Nut", "M3", "Brass", "squarenut M3 null null brass"],
    ["Square Nut", "M3×5", null, "null"],
    ["Square Nut DIN 562", "M3", null, "null"],
    ["Thin Square Nut", "M3", null, "null"],
    ["Square Weld Nut", "M6", null, "null"],
    ["Square Hex Nut", "M3", null, "null"],
    ["Nut DIN 562", "M4", "Steel", "null"],
    ["Square Nut", "M3", "Nylon", "null"],
    ["Square Nut", "M12", null, "null"],
    ["Square Nut (20PCS) - AB902", "M3", null, "null"],
    ["Square Nut", "", null, "null"],
  ],
  locknut: [
    ["Self Locking Nut", "M3", "Carbon Steel", "nylocnut M3 null null steel"],
    ["Self Locking Hex Nut", "M3", null, "nylocnut M3 null null steel"],
    ["Self-Locking Nut", "M4", "Steel", "nylocnut M4 null null steel"],
    ["Nyloc Nut", "M3", "Steel", "nylocnut M3 null null steel"],
    ["Nylock Nut", "M3", null, "nylocnut M3 null null steel"],
    ["Nylon Insert Lock Nut", "M4", null, "nylocnut M4 null null steel"],
    ["Nut DIN 985", "M3", "Steel", "nylocnut M3 null null steel"],
    [
      "M3 Hexagon Nylon Locking Nuts (DIN 985) - Stainless Steel (A2)",
      "",
      null,
      "nylocnut M3 null null steel",
    ],
    ["Lock Nut", "M5", null, "null"],
    ["Locknut", "M5", null, "null"],
    ["All-metal lock nut DIN 980", "M6", null, "null"],
    ["Stop Nut", "M4", null, "null"],
    ["Prevailing torque nut ISO 7042", "M6", null, "null"],
    ["Flange Lock Nut", "M5", null, "null"],
    ["M3 Carbon Steel Self Locking Hex Nut (20PCS) - AB903", "", null, "null"],
  ],
};

const expected = (draws: NonNullable<Row["draws"]>): PartDrawing => ({
  type: draws[0] as PartDrawing["type"],
  thread: draws[1] as PartDrawing["thread"],
  length: draws[2],
  outerDiameter: draws[3],
  material: draws[4] as PartDrawing["material"],
});

describe("partDrawing", () => {
  it("has a table of at least 60 names", () => {
    expect(ROWS.length).toBeGreaterThanOrEqual(60);
    expect(ROWS.filter((r) => r.draws).length).toBeGreaterThanOrEqual(30);
    expect(ROWS.filter((r) => !r.draws).length).toBeGreaterThanOrEqual(30);
  });

  it.each(
    ROWS.map(
      (r) =>
        [
          `${r.name} | ${r.spec ?? "-"} | ${r.material ?? "-"} | ${r.kind}: ${r.why}`,
          r,
        ] as const,
    ),
  )("%s", (_label, r) => {
    const got = partDrawing({
      name: r.name,
      spec: r.spec,
      material: r.material,
      kind: r.kind,
    });
    expect(got).toEqual(r.draws ? expected(r.draws) : null);
  });

  it("covers every part type, every material and every rule of the brief", () => {
    const types = new Set(ROWS.flatMap((r) => (r.draws ? [r.draws[0]] : [])));
    for (const group of Object.values(NEW_ROWS)) {
      for (const [, , , want] of group) {
        if (want !== "null") types.add(want.split(" ")[0] as string);
      }
    }
    expect([...types].sort()).toEqual([...PICTURE_TYPES].sort());
    const materials = new Set(
      ROWS.flatMap((r) => (r.draws ? [r.draws[4]] : [])),
    );
    expect([...materials].sort()).toEqual(["black", "brass", "steel"]);
  });

  it("does not throw on odd input", () => {
    for (const name of [
      undefined,
      null,
      "",
      "   ",
      "\u0000",
      "M",
      "x",
      "ねじ",
      "x".repeat(10_000),
    ]) {
      expect(() =>
        partDrawing({ name, spec: "M3", material: "Steel" }),
      ).not.toThrow();
    }
    for (const spec of [
      undefined,
      null,
      "",
      "M",
      "Mx",
      "M3×",
      "×8",
      "M3×8×",
      "M3x8x4x5",
      "M١٢",
    ]) {
      expect(() => partDrawing({ name: "Hex Nut", spec })).not.toThrow();
    }
  });

  it("gives the same answer twice", () => {
    const input = {
      name: "BHCS Machine Screw",
      spec: "M4×10",
      material: "Carbon Steel",
    };
    expect(partDrawing(input)).toEqual(partDrawing(input));
  });
});

/** A drawing in the golden file's format, or "null". */
const show = (d: ReturnType<typeof partDrawing>) =>
  d
    ? `${d.type} ${d.thread} ${d.length} ${d.outerDiameter} ${d.material}`
    : "null";

describe("the types added after the six", () => {
  for (const [group, rows] of Object.entries(NEW_ROWS)) {
    it.each(rows)(`${group}: %s | %s | %s`, (name, spec, material, want) => {
      expect(show(partDrawing({ name, spec, material, kind: "part" }))).toBe(
        want,
      );
    });
  }

  it("a self-locking nut is a nylon-insert nut unless it says all metal, another style or a size not drawn", () => {
    const show2 = (name: string, spec: string, material: string | null) =>
      show(partDrawing({ name, spec, material, kind: "part" }));
    expect(show2("Self Locking Nut", "M3", "Black")).toBe(
      "nylocnut M3 null null black",
    );
    expect(show2("Self Locking Nut", "M10", null)).toBe(
      "nylocnut M10 null null steel",
    );
    for (const [name, spec, material] of [
      ["Metal Self Locking Nut", "M3", null],
      ["Self Locking Nut", "M3", "All metal"],
      ["Self Locking Nut", "M3", "Nylon"],
      ["Self Locking Nut", "M2", null],
      ["Self Locking Nut", "M2.5", null],
      ["Self Locking Nut", "M12", null],
      ["Self Locking Nut", "M3×12", null],
      ["Square Self Locking Nut", "M3", null],
      ["Self Locking Flange Nut", "M5", null],
      ["Self Locking Nut DIN 934", "M3", null],
      ["Self Locking Nut ISO 7040", "M3", null],
      ["Nylon Insert Nut", "M3", null],
      ["Nylon Nut", "M3", null],
    ] as const) {
      expect(show2(name, spec, material), `${name} ${spec}`).toBe("null");
    }
    expect(NEW_ROWS.locknut).toHaveLength(15);
  });

  it("an all-metal lock nut that names DIN 985 has no picture: the words and the number contradict", () => {
    const show2 = (name: string, spec: string, material: string | null) =>
      show(partDrawing({ name, spec, material, kind: "part" }));
    for (const [name, spec, material] of [
      ["Metal Self Locking Nut DIN 985", "M3", null],
      ["Metal Lock Nut DIN 985", "M3", null],
      ["Metallic Lock Nut DIN 985", "M3", null],
      ["Lock Nut DIN 985", "M3", "All metal"],
      ["Nut DIN 985", "M3", "All metal"],
    ] as const) {
      expect(show2(name, spec, material), `${name} ${spec}`).toBe("null");
    }
    // A Material that says all metal wins over a name that says nylon: no picture.
    for (const name of [
      "Nyloc Nut DIN 985",
      "Nyloc Nut",
      "Nylon Insert Lock Nut",
    ]) {
      expect(show2(name, "M3", "All metal"), `${name} All metal`).toBe("null");
      expect(show2(name, "M3", "All-metal"), `${name} All-metal`).toBe("null");
    }
    // Still drawn: DIN 985 alone, or with nylon in the name.
    expect(show2("Nut DIN 985", "M3", null)).toBe(
      "nylocnut M3 null null steel",
    );
    expect(show2("Metal Nut DIN 985", "M3", null)).toBe(
      "nylocnut M3 null null steel",
    );
    expect(show2("Metal Nylon Lock Nut DIN 985", "M3", null)).toBe(
      "nylocnut M3 null null steel",
    );
  });

  it('"Domed" and "Dome Head" on a self-tapping screw draw the button head, as "Button Head" does', () => {
    const show2 = (name: string) =>
      show(partDrawing({ name, spec: "BT3×8", material: null, kind: "part" }));
    const button = show2("Button Head Self Tapping Screw");
    expect(button).not.toBe("null");
    expect(show2("Domed Self Tapping Screw")).toBe(button);
    expect(show2("Dome Head Self Tapping Screw")).toBe(button);
    expect(show2("Domed Head Self-Tapping Screw")).toBe(button);
    // Beside another head's word: two heads, no picture (as "Button Socket Head" gives).
    expect(show2("Button Socket Head Self Tapping Screw")).toBe("null");
    expect(show2("Domed Socket Head Self Tapping Screw")).toBe("null");
    expect(show2("Domed Pan Head Self Tapping Screw")).toBe("null");
  });

  it("the thirty sample items: all 30 drawn", () => {
    const items: [string, string, string | null][] = [
      ...[6, 8, 10, 12, 16, 20, 25, 30, 35, 40, 50].map(
        (length): [string, string, string | null] => [
          "D3 Dowel Pin",
          `3×${length} mm`,
          "Stainless Steel",
        ],
      ),
      ...[10, 20, 30, 40, 50].map((length): [string, string, string | null] => [
        "D5 Dowel Pin",
        `5×${length} mm`,
        "Stainless Steel",
      ]),
      ...[5, 6, 10, 20, 25].map((diameter): [string, string, string | null] => [
        "Round Magnet",
        `${diameter}×3 mm`,
        "Neodymium N52",
      ]),
      ["Self Tapping Screw", "BT3×8", null],
      ["Self Tapping Screw", "BT3×10", null],
      ["Self Tapping Screw", "BT3×12", null],
      ["Smooth Ball Spring Plunger", "2×3 mm", null],
      ["Smooth Ball Spring Plunger", "3×4 mm", null],
      ["Smooth Ball Spring Plunger", "4×5 mm", null],
      ["Flat Washer", "M3×6×0.5", "Carbon Steel"],
      ["Self Locking Nut", "M3", "Carbon Steel"],
      ["Square Nut", "M3", "Carbon Steel"],
    ];
    expect(items).toHaveLength(30);
    const undrawn = items.filter(
      ([name, spec, material]) =>
        partDrawing({ name, spec, material, kind: "part" }) === null,
    );
    expect(undrawn).toEqual([]);
    expect(items.length - undrawn.length).toBe(30);
  });

  it("draws what todayDrawing draws wherever that draws: the newer rules look only where it gave null", () => {
    let today = 0;
    for (const kind of GOLDEN_KINDS) {
      for (const name of GOLDEN_NAMES) {
        for (const spec of GOLDEN_SPECS) {
          for (const material of GOLDEN_MATERIALS) {
            const input = { name, spec, material, kind };
            const before = todayDrawing(input);
            if (before) {
              today++;
              expect(partDrawing(input)).toEqual(before);
            }
          }
        }
      }
    }
    expect(today).toBeGreaterThan(1000);
  });
});
