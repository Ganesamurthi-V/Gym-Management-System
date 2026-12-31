"use client";

import toast from "react-hot-toast";
import type { Worksheet } from "exceljs";
import { useState, useRef, useEffect } from "react";
import { Upload, ArrowLeft, Check, AlertTriangle, Shuffle, FileSpreadsheet, Zap, X, FolderOpen, Search, Hash, CheckCircle2 } from "lucide-react";
import { clearImportStorage, removeImportKeys } from "@/lib/import/storage";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import {
  cellStr as sharedCellStr,
  normalizePlan,
  normalizeGender,
  normalizePaymentMode,
  normalizeAge,
  normalizeAmount,
  normalizeDob,
  normalizeMemberNumber,
  isRecognizedPlan,
} from "@/lib/import/normalizers";
import { runImportPipeline } from "@/lib/import/pipeline";
import { checkImportFile, declaredUncompressedSize, MAX_SHEET_ROWS, MAX_SHEET_COLUMNS, MAX_XLSX_UNCOMPRESSED_BYTES } from "@/lib/import/schema";
import { groupPlanNames, recognizePlanMonths, type PlanNameGroup } from "@/lib/import/plan-matching";
import { detectDateOrder, monthsForPlan, parseStartDate, planForMonths, type DateOrder } from "@/lib/import/membershipDates";
import { gymChoiceValue, gymPlanFromChoice, gymPlanLabel, nearestStandard, suggestGymPlan, type GymPlanChoice } from "@/lib/import/gymPlans";
import { todayIST } from "@/lib/utils";
import { ArrowRight } from "lucide-react";
import WizardHeader from "@/components/import/WizardHeader";
import PlanNotice from "@/components/subscription/PlanNotice";
import { PLAN_MEMBER_LIMIT } from "@/lib/subscription-utils";
import { api } from "@/lib/api/client";
import { oneEditDistance } from "@/lib/import/one-edit";

export interface ImportedRow {
  name: string;
  phone: string;
  plan: string;
  category?: string;
  start_date: string;
  /** Exact plan length in months when the sheet states one that differs from the plan label ("18 months" is labelled annual). */
  duration_months?: number;
  /** The owner says this is a different person from the member with the same name and phone. */
  add_anyway?: boolean;
  /** Name of the gym's own saved plan the owner linked this row to (the server re-checks it). */
  plan_name?: string;
  /** True when the sheet had no start date column, so today was filled in. The owner must confirm before importing. */
  _start_defaulted?: boolean;
  /** True while the start date is blank or unreadable; the row is skipped until the owner fixes it. */
  _start_invalid?: boolean;
  amount: string;
  payment_mode: string;
  gender: string;
  age: string;
  date_of_birth?: string;
  area: string;
  member_number: string;
  /** Original ID from the source file, preserved as legacy reference */
  legacy_member_id?: string;
  _rowId?: number;
  _status?: "ok" | "error";
  _error?: string;
  _area_confidence?: number;
  _area_matched_by?: string;
  _id_auto?: boolean;
  _id_conflict?: boolean;
  _id_missing?: boolean;
  _rawPlan?: string;
  _original_area?: string;
}

const EXPECTED_COLUMNS = [
  { key: "name", label: "Name", required: true },
  { key: "phone", label: "Phone", required: true },
  { key: "member_number", label: "Member #", required: false },
  { key: "plan", label: "Plan", required: false },
  { key: "category", label: "Category", required: false },
  { key: "start_date", label: "Start Date", required: false },
  { key: "amount", label: "Amount", required: false },
  { key: "payment_mode", label: "Payment Mode", required: false },
  { key: "gender", label: "Gender", required: false },
  { key: "age", label: "Age", required: false },
  { key: "date_of_birth", label: "Date of Birth", required: false },
  { key: "area", label: "Area", required: false },
];

const COLUMN_ALIASES: Record<string, string[]> = {
  name: [
    // Generic
    "name", "fullname", "full name", "full_name",
    // Client/Customer variants
    "client", "clientname", "client name", "client_name",
    "customer", "customername", "customer name", "customer_name",
    // Member variants
    "membername", "member name", "member_name",
    // Person/Student
    "person", "personname", "person name", "person_name",
    "studentname", "student name", "student_name",
    // Subscriber/User
    "subscriber", "subscribername", "subscriber name",
    "username", "user name", "user_name",
    // Indian gym software exports
    "gymname", "gym member", "trainee", "traineename",
    "participant", "participantname",
    // First + Last combined
    "firstname", "first name", "first_name",
    "lastname", "last name", "last_name",
    "fname", "lname", "f_name", "l_name",
    // Display name
    "displayname", "display name", "display_name",
    "contactname", "contact name", "contact_name",
  ],

  phone: [
    // Generic
    "phone", "phoneno", "phone no", "phone_no",
    "phonenumber", "phone number", "phone_number",
    // Mobile
    "mobile", "mobileno", "mobile no", "mobile_no",
    "mobilenumber", "mobile number", "mobile_number",
    // Contact
    "contact", "contactno", "contact no", "contact_no",
    "contactnumber", "contact number", "contact_number",
    // Cell/WhatsApp
    "cell", "cellphone", "cell phone", "cell_phone",
    "whatsapp", "whatsappno", "whatsapp no", "whatsapp_no",
    "whatsappnumber", "whatsapp number",
    // Short forms
    "mob", "ph", "tel", "telephone",
    // Indian variants
    "mobileno.", "ph no", "phno", "phone.", "mobile.",
    "contactno.", "contact.", "mob no", "mobno",
    // Primary/Secondary
    "primaryphone", "primary phone", "primary_phone",
    "primarymobile", "primary mobile",
    "phone1", "phone 1", "mobile1", "mobile 1",
  ],

  member_number: [
    // Standard
    "member_number", "membernumber", "member number",
    // Client code — must be listed BEFORE name aliases to win priority
    "clientcode", "client code", "client_code",
    "customercode", "customer code", "customer_code",
    "membercode", "member code", "member_code",
    "memberid", "member id", "member_id",
    "member#", "member #", "mem#", "mem #",
    // ID variants
    "id", "no", "num", "number", "#",
    "clientid", "client id", "client_id",
    "customerid", "customer id", "customer_id",
    "personid", "person id", "person_id",
    "userid", "user id", "user_id",
    "subscriberId", "subscriber id", "subscriber_id",
    // Serial/Roll
    "sl", "slno", "sl no", "sl_no",
    "serial", "serialno", "serial no", "serial_no",
    "serialnumber", "serial number", "serial_number",
    "rollno", "roll no", "roll_no",
    "rollnumber", "roll number", "roll_number",
    // Registration
    "regid", "reg id", "reg_id",
    "regno", "reg no", "reg_no",
    "registrationid", "registration id", "registration_id",
    "registrationnumber", "registration number", "registration_number",
    "regnum", "reg num", "reg_num",
    // Gym-specific
    "gymid", "gym id", "gym_id",
    "gymno", "gym no", "gym_no",
    "gymmemberid", "gym member id",
    "membercode", "member code", "member_code",
    "membershipid", "membership id", "membership_id",
    "membershipno", "membership no", "membership_no",
    // Admission
    "admissionno", "admission no", "admission_no",
    "admissionid", "admission id", "admission_id",
    "admno", "adm no", "adm_no",
    // Trainee/Student
    "traineeid", "trainee id", "trainee_id",
    "studentid", "student id", "student_id",
    "participantid", "participant id", "participant_id",
    // Short
    "mid", "cid", "uid", "pid",
    "personnumber", "person number", "person_number",
  ],

  plan: [
    // Standard
    "plan", "planname", "plan name", "plan_name",
    "plantype", "plan type", "plan_type",
    // Membership
    "membership", "membershipplan", "membership plan", "membership_plan",
    "membershiptype", "membership type", "membership_type",
    "membershipname", "membership name", "membership_name",
    // Package/Subscription
    "package", "packagename", "package name", "package_name",
    "packagetype", "package type", "package_type",
    "subscription", "subscriptiontype", "subscription type", "subscription_type",
    "subscriptionplan", "subscription plan", "subscription_plan",
    // Duration/Period
    "duration", "period", "tenure",
    "planperiod", "plan period", "plan_period",
    "membershiptier", "membership tier", "tier",
    // Type
    "pricingplan", "pricing plan", "pricing_plan",
    // Indian gym exports
    "gymplan", "gym plan", "gym_plan",
    "gympackage", "gym package", "gym_package",
    "scheme", "schemename", "scheme name",
    "batch", "batchname", "batch name",
  ],

  category: [
    "category", "plancategory", "plan category", "plan_category",
    "membershipcategory", "membership category", "type"
  ],

  start_date: [
    // Standard
    "start_date", "startdate", "start date",
    "startingdate", "starting date", "starting_date",
    // Joining
    "joiningdate", "joining date", "joining_date",
    "joindate", "join date", "join_date",
    "joinedon", "joined on", "joined_on",
    "joineddate", "joined date", "joined_date",
    "dateofjoining", "date of joining", "date_of_joining",
    "doj",
    // Admission
    "admissiondate", "admission date", "admission_date",
    "admdate", "adm date", "adm_date",
    // Enrollment
    "enrolldate", "enroll date", "enroll_date",
    "enrollmentdate", "enrollment date", "enrollment_date",
    "enrolledon", "enrolled on", "enrolled_date",
    // Registration
    "registrationdate", "registration date", "registration_date",
    "regdate", "reg date", "reg_date",
    // Generic date
    "date", "from", "fromdate", "from date", "from_date",
    "createdat", "created_at", "created at", "created_date",
    "activationdate", "activation date", "activation_date",
    "membershipstart", "membership start", "membership_start",
    "planstart", "plan start", "plan_start",
    "subscriptionstart", "subscription start",
    "commencementdate", "commencement date",
    "effectivedate", "effective date", "effective_date",
    "validfrom", "valid from", "valid_from",
    "startson", "starts on",
  ],

  amount: [
    // Generic
    "amount", "amountpaid", "amount paid", "amount_paid",
    "paidamount", "paid amount", "paid_amount",
    // Fee
    "fee", "fees", "feeamount", "fee amount", "fee_amount",
    "membershipfee", "membership fee", "membership_fee",
    "planfee", "plan fee", "plan_fee",
    "gymfee", "gym fee", "gym_fee",
    "subscriptionfee", "subscription fee", "subscription_fee",
    "monthlyfee", "monthly fee", "monthly_fee",
    "annualfee", "annual fee", "annual_fee",
    // Price/Cost
    "price", "cost", "charge", "charges",
    "totalamount", "total amount", "total_amount",
    "totalfee", "total fee", "total_fee",
    "totalpaid", "total paid", "total_paid",
    // Payment
    "payment", "paymentamount", "payment amount", "payment_amount",
    "paidsum", "paid sum",
    // Currency
    "rs", "inr", "rupees", "₹",
    "paid", "collected",
    // Package amount
    "packageamount", "package amount", "package_amount",
    "packageprice", "package price", "package_price",
    "planprice", "plan price", "plan_price",
    "planrate", "plan rate", "plan_rate",
    // Received
    "amountreceived", "amount received", "amount_received",
    "receivedamount", "received amount", "received_amount",
    "feecollected", "fee collected", "fee_collected",
  ],

  payment_mode: [
    // Standard
    "payment_mode", "paymentmode", "payment mode",
    "paymenttype", "payment type", "payment_type",
    "paymentmethod", "payment method", "payment_method",
    // Short
    "mode", "paymode", "pay mode", "pay_mode",
    "paytype", "pay type", "pay_type",
    "method", "transactiontype", "transaction type", "transaction_type",
    // How paid
    "paidby", "paid by", "paid_by",
    "paidvia", "paid via", "paid_via",
    "paymentvia", "payment via",
    "modeofpayment", "mode of payment", "mode_of_payment",
    "paymentstatus", "payment status",
  ],

  gender: [
    // Standard
    "gender", "sex",
    "gendertype", "gender type", "gender_type",
    // Variants
    "male/female", "m/f", "m/f/o",
    "gendername", "gender name",
    // Indian forms
    "sex/gender", "gender/sex",
  ],

  age: [
    // Standard
    "age", "years", "yrs",
    // years_old, age_years variants
    "yearsold", "years old", "years_old",
    "ageyrs", "age yrs", "age_yrs",
    "memberage", "member age", "member_age",
    "ageyears", "age years", "age_years",
    "ageinyyears", "age in years",
    // Current age
    "currentage", "current age", "current_age",
    "clientage", "client age", "client_age",
    "customerage", "customer age",
  ],

  date_of_birth: [
    "dob", "dateofbirth", "date of birth", "date_of_birth",
    "birthdate", "birth date", "birth_date",
    "birthday", "birth day", "birthdays",
    "bornon", "born on", "dateofbirthdob",
  ],

  area: [
    // Standard
    "area", "areaname", "area name", "area_name",
    "locality", "localityname", "locality name",
    "location", "locationname", "location name", "location_name",
    // Address variants
    "address", "addr", "fulladdress", "full address", "full_address",
    "homeaddress", "home address", "home_address",
    "residentialaddress", "residential address",
    "permanentaddress", "permanent address",
    // Place
    "place", "placename", "place name", "place_name",
    "zone", "zonename", "zone name", "zone_name",
    "region", "regionname", "region name",
    // City/Town
    "city", "cityname", "city name", "city_name",
    "town", "townname", "town name",
    "village", "villagename", "village name",
    // Neighborhood
    "neighbourhood", "neighborhood",
    "sector", "sectorname", "sector name",
    "colony", "colonyname", "colony name",
    "street", "streetname", "street name",
    "landmark", "nearbylandmark", "nearby landmark",
    // Postal
    "pincode", "pin code", "pin_code",
    "zipcode", "zip code", "zip_code",
    "postalcode", "postal code", "postal_code",
    // Indian specific
    "taluk", "taluka", "mandal", "ward",
    "district", "districtname", "district name",
    "nagar", "nagara",
  ],
};

function norm(s: string): string { return s.toLowerCase().replace(/[^a-z0-9]/g, ""); }

const ALIAS_MAP = new Map<string, string>();
for (const [field, aliases] of Object.entries(COLUMN_ALIASES)) {
  for (const alias of aliases) ALIAS_MAP.set(norm(alias), field);
}

function detectField(header: string): string | null {
  const n = norm(header);
  if (!n) return null;

  // 1. Exact match — highest priority
  if (ALIAS_MAP.has(n)) return ALIAS_MAP.get(n)!;

  // 2. Substring match — only when the alias is a meaningful standalone word (≥5 chars)
  //    AND the match is unambiguous (only one field matches)
  if (n.length >= 5) {
    const substringMatches: string[] = [];
    for (const [alias, field] of ALIAS_MAP.entries()) {
      // alias is fully contained in header (e.g. "phone" in "primaryphone")
      if (alias.length >= 5 && n.includes(alias) && !substringMatches.includes(field)) {
        substringMatches.push(field);
      }
    }
    // Only use substring match if exactly one field matched — avoids ambiguity
    if (substringMatches.length === 1) return substringMatches[0];
  }

  // 3. Fuzzy match — tight tolerance, skip if length difference is too large
  let bestField: string | null = null, bestDist = Infinity;
  for (const [alias, field] of ALIAS_MAP.entries()) {
    if (Math.abs(n.length - alias.length) > 2) continue; // tighter than before
    const dist = oneEditDistance(n, alias);
    // Very tight: only 1 edit allowed, and only for aliases ≥ 6 chars
    const maxAllowed = alias.length >= 6 ? 1 : 0;
    if (dist <= maxAllowed && dist < bestDist) { bestDist = dist; bestField = field; }
  }
  return bestField;
}

function buildColumnMap(headers: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  headers.forEach((h, i) => {
    const field = detectField(h);
    if (field && !(field in map)) map[field] = i + 1;
  });
  return map;
}

function cellStr(value: unknown): string { return sharedCellStr(value); }

function getCol(row: any, colMap: Record<string, number>, field: string): string {
  const idx = colMap[field];
  if (!idx) return "";
  return cellStr(row.getCell(idx).value);
}


const STAGES = [
  { id: 1, Icon: FolderOpen, label: "Reading file" },
  { id: 2, Icon: Search, label: "Detecting columns" },
  { id: 3, Icon: Zap, label: "Processing rows" },
  { id: 4, Icon: Hash, label: "Assigning member IDs" },
  { id: 5, Icon: CheckCircle2, label: "Finalizing" },
];

// The uploaded File cannot be put in sessionStorage, and React state is dropped
// every time the wizard leaves this page for /review or /edit. Holding it at
// module level keeps it for the whole visit, so coming back to step 2 through the
// step icons can still re-read the sheet. Only a full page reload loses it.
let heldFile: File | null = null;
// The sheet parsed from that file, so confirming the columns does not load and unpack it a second time.
// Set only once it has passed the size limits, and dropped as soon as the rows are built (memory).
let heldSheet: { file: File; ws: Worksheet } | null = null;

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export default function ImportPage() {
  const [parsing, setParsing] = useState(false);
  const [parseStage, setParseStage] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  // The first click on the upload zone shows a plan reminder before the file picker opens (see the zone below).
  const [planTip, setPlanTip] = useState<'hidden' | 'shown' | 'done'>('hidden');
  const [fileName, setFileName] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Plan names the file uses that state no duration, with spellings of the same
  // name collected into one group so the owner maps "Gold" once, not per spelling.
  const [unmappedPlans, setUnmappedPlans] = useState<PlanNameGroup[]>([]);
  const [planMapping, setPlanMapping] = useState<Record<string, string>>({});
  // The gym's saved plans (Plans page). Empty = the built-in monthly / quarterly / annual choices only.
  const [gymPlans, setGymPlans] = useState<GymPlanChoice[]>([]);
  // Why the saved plans could not be read, so an empty list is never mistaken for "no plans saved".
  const [plansError, setPlansError] = useState<string | null>(null);
  const [tempImportState, setTempImportState] = useState<{
    parsedRows: ImportedRow[];
    detectedColumns: Record<string, string>;
    fileName: string;
  } | null>(null);

  // New states for column mapping
  // Which of this page's three steps is on screen. Held in state rather than read
  // from the URL at render time: the URL only catches up after a navigation has
  // finished, and until it did the page drew the step the owner had just left.
  const [view, setView] = useState<1 | 2 | 3>(1);
  // False until the wizard's saved state has been read back from sessionStorage.
  const [restored, setRestored] = useState(false);
  const [fileHeaders, setFileHeaders] = useState<string[]>([]);
  const [fileSamples, setFileSamples] = useState<Record<string, string>>({});
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [tempFile, setTempFileState] = useState<File | null>(heldFile);
  const setTempFile = (file: File | null) => { heldFile = file; setTempFileState(file); };
  // True when step 2 was asked to re-read a sheet the browser no longer holds.
  const [needsFile, setNeedsFile] = useState(false);
  // Whether a member list has already been built (and so later steps hold edits).
  const [hasRows, setHasRows] = useState(false);

  const router = useRouter();
  const searchParams = useSearchParams();
  const stepParam = searchParams.get("step");

  // Moving between steps 1–3 never leaves this page, so it goes through the
  // History API: router.push() on a query-string change makes a server round trip
  // (~300 ms on 4G) just to re-render the same client component.
  function goStep(step: 1 | 2 | 3, mode: "push" | "replace" = "replace") {
    setView(step);
    const url = `/owner/import?step=${step}`;
    if (mode === "push") window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }

  // Leaving for /review or /edit. The progress screen stays up until this page is
  // unmounted by the new one, so nothing from the old step shows in between.
  function leaveTo(path: string) {
    setParseStage(5);
    setParsing(true);
    router.push(path);
  }

  // Plan cap shown before a file is chosen. Informational only: it stays null while
  // loading or on any error so a failed lookup never blocks the import.
  const [importLimit, setImportLimit] = useState<{ plan: string; maxRows: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.get<{ data?: { plan?: string; maxRows?: number | null } }>("/api/import/limits")
      .then(res => {
        const d = res?.data;
        if (!cancelled && d && typeof d.maxRows === "number" && d.plan) setImportLimit({ plan: d.plan, maxRows: d.maxRows });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Restore wizard step state from sessionStorage so clicking step icons never loses data
  useEffect(() => {
    const storedFileName = sessionStorage.getItem("import_file_name");
    if (storedFileName) setFileName(storedFileName);

    const storedHeaders = sessionStorage.getItem("import_file_headers");
    const storedSamples = sessionStorage.getItem("import_file_samples");
    const storedColMap = sessionStorage.getItem("import_column_mapping");

    if (storedHeaders && storedSamples) {
      try {
        const headers = JSON.parse(storedHeaders);
        const samples = JSON.parse(storedSamples);
        setFileHeaders(headers);
        setFileSamples(samples);
        if (storedColMap) setColumnMapping(JSON.parse(storedColMap));
      } catch {}
    }

    const storedUnmapped = sessionStorage.getItem("import_unmapped_plans");
    const storedPlanMap = sessionStorage.getItem("import_plan_mapping");
    if (storedUnmapped) {
      try {
        setUnmappedPlans(JSON.parse(storedUnmapped));
        if (storedPlanMap) setPlanMapping(JSON.parse(storedPlanMap));
        const storedGymPlans = sessionStorage.getItem("import_gym_plans");
        if (storedGymPlans) setGymPlans(JSON.parse(storedGymPlans));
      } catch {}
    }

    // The plan list kept in the session was read when the file was uploaded. Plans added or changed
    // since (the "Add your plans" link opens the Plans page) must show up on coming back, so re-read them.
    if (storedUnmapped) {
      (async () => {
        try {
          const res = await api.get<{ data?: { plans?: GymPlanChoice[] } }>("/api/import/gym-plans");
          const fresh = res?.data?.plans;
          if (!fresh) return;
          const before: GymPlanChoice[] = JSON.parse(sessionStorage.getItem("import_gym_plans") ?? "[]");
          if (JSON.stringify(before) === JSON.stringify(fresh)) return;
          setGymPlans(fresh);
          sessionStorage.setItem("import_gym_plans", JSON.stringify(fresh));
          // Choices made against the old list may name a plan that is gone; start from fresh suggestions.
          const groups: { variants: { raw: string }[] }[] = JSON.parse(storedUnmapped);
          const remapped: Record<string, string> = {};
          groups.forEach(g => g.variants.forEach(v => {
            const hit = suggestGymPlan(v.raw, fresh);
            remapped[v.raw] = hit ? gymChoiceValue(hit) : (nearestStandard(v.raw) ?? "");
          }));
          setPlanMapping(remapped);
          sessionStorage.setItem("import_plan_mapping", JSON.stringify(remapped));
          setPlansError(null);
        } catch (e) { setPlansError(e instanceof Error ? e.message : "Could not load your plans"); }
      })();
    }

    const storedTempState = sessionStorage.getItem("import_temp_state");
    if (storedTempState) {
      try {
        setTempImportState(JSON.parse(storedTempState));
      } catch {}
    }

    const rowsBuilt = !!sessionStorage.getItem("import_rows");
    setHasRows(rowsBuilt);

    let next: 1 | 2 | 3 = 1;
    if (stepParam === "2") {
      next = 2;
    } else if (stepParam === "3") {
      // Step 3 has nothing to show until the sheet has been read: without this the
      // page claimed "all plans recognized" for a file it never processed, and its
      // Proceed button bounced off /review straight back to step 2.
      next = !rowsBuilt && !storedTempState ? (storedHeaders ? 2 : 1) : 3;
    } else if (!stepParam) {
      // Default: if unmapped plans exist, show step 3; if column mapping exists, show step 2
      if (storedUnmapped && JSON.parse(storedUnmapped).length > 0) next = 3;
      else if (storedHeaders && JSON.parse(storedHeaders).length > 0) next = 2;
    }
    if (stepParam && String(next) !== stepParam) goStep(next);
    else setView(next);
    setRestored(true);
  }, [stepParam]);

  function proceedWithRows(pipelineRows: ImportedRow[], hasIdCol: boolean) {
    sessionStorage.setItem("import_rows", JSON.stringify(pipelineRows));
    sessionStorage.setItem("import_rows_original", JSON.stringify(pipelineRows.map(r => ({ ...r }))));
    sessionStorage.setItem("import_has_id_col", hasIdCol ? "1" : "0");
    leaveTo("/owner/import/edit");
  }

  // Anything that throws while the progress screen is up (the spreadsheet library failing to
  // load offline, storage full) would otherwise leave it spinning for good.
  function importStepFailed() {
    setParsing(false);
    toast.error("Could not process the file. Check your internet and try again.");
  }

  async function applyPlanMappingAndProceed() {
    try { await buildMappedRows(); } catch { importStepFailed(); }
  }

  async function processFile(file: File, userMapping?: Record<string, string>) {
    try { await readFile(file, userMapping); } catch { importStepFailed(); }
  }

  async function buildMappedRows() {
    let currentState = tempImportState;
    if (!currentState) {
      const stored = sessionStorage.getItem("import_temp_state");
      if (stored) {
        try { currentState = JSON.parse(stored); } catch {}
      }
    }

    // Coming back to this step and leaving the durations as they were must not
    // rebuild the list — that would throw away every edit made in later steps.
    const applied = sessionStorage.getItem("import_plan_mapping_applied");
    const unchanged = hasRows && applied !== null && sameJson(JSON.parse(applied), planMapping);
    if (unchanged || !currentState) {
      if (hasRows) { leaveTo("/owner/import/edit"); return; }
      alert("Please upload a file first.");
      return;
    }

    setParsing(true);
    setParseStage(4);

    const mappedRows = currentState.parsedRows.map(r => {
      const choice = r._rawPlan ? planMapping[r._rawPlan] : undefined;
      if (r._rawPlan && choice) {
        const gp = gymPlanFromChoice(gymPlans, choice);
        if (gp) {
          // The chosen plan decides label, category and exact length; the server re-checks all three.
          const label = planForMonths(gp.months);
          return {
            ...r,
            plan: label,
            category: gp.category,
            plan_name: gp.planName,
            duration_months: gp.months !== monthsForPlan(label) ? gp.months : undefined,
          };
        }
        // A standard label keeps an exact stated length that belongs to it ("18 months" -> annual, 18).
        const stated = recognizePlanMonths(r._rawPlan);
        return {
          ...r,
          plan: choice,
          plan_name: undefined,
          duration_months: stated !== null && planForMonths(stated) === choice && stated !== monthsForPlan(choice) ? stated : undefined,
        };
      }
      return r;
    });

    const { rows: pipelineRows } = await runImportPipeline(mappedRows, {
      onStage: stage => { if (stage === "ids") setParseStage(5); },
    });

    // The groups and the parsed sheet stay in storage so this step can be reopened
    // and a duration changed. The area review is dropped: it described the old list.
    sessionStorage.setItem("import_plan_mapping_applied", JSON.stringify(planMapping));
    removeImportKeys("import_review_state");
    proceedWithRows(pipelineRows, !!currentState.detectedColumns.member_number);
  }

  async function readFile(file: File, userMapping?: Record<string, string>) {
    const fileCheck = checkImportFile(file);
    if (!fileCheck.ok) { alert(fileCheck.message); return; }

    setFileName(file.name);
    setNeedsFile(false);
    // Read before the wipe below: choosing the same sheet again (after a reload
    // dropped it) should keep the column choices already made for it.
    const previousHeaders = sessionStorage.getItem("import_file_headers");
    const previousMapping = sessionStorage.getItem("import_column_mapping");
    if (!userMapping) {
      // Starting a fresh file — drop any PII left over from a previous attempt.
      heldSheet = null;
      clearImportStorage();
      setUnmappedPlans([]);
      setPlanMapping({});
      setGymPlans([]);
      setTempImportState(null);
      setHasRows(false);
    }

    setParsing(true);
    setParseStage(1);

    // Asked while the sheet is read, so the owner does not wait for one and then the other.
    const plansRequest = userMapping ? api.get<{ data?: { plans?: GymPlanChoice[] } }>("/api/import/gym-plans") : null;
    plansRequest?.catch(() => {}); // Handled where it is awaited; the read may stop before that.

    let ws = heldSheet?.file === file ? heldSheet.ws : undefined;
    if (!ws) {
      const ExcelJSModule = await import("exceljs");
      const ExcelJS = ExcelJSModule.default || ExcelJSModule;
      setParseStage(2);

      const isCSV = /\.csv$/i.test(file.name);
      const wb = new ExcelJS.Workbook();
      try {
        if (isCSV) {
          const text = await file.text();
          const lines = text.split(/\r?\n/).filter(Boolean);
          if (lines.length - 1 > MAX_SHEET_ROWS) { alert(`File has too many rows (max ${MAX_SHEET_ROWS.toLocaleString("en-IN")}).`); setParsing(false); return; }
          const ws = wb.addWorksheet("Sheet1");
          lines.forEach(line => ws.addRow(
            line.split(",").slice(0, MAX_SHEET_COLUMNS + 1).map(v => {
              const val = v.trim().replace(/^"|"$/g, "");
              return /^[=+\-@]/.test(val) ? "'" + val : val;
            })
          ));
        } else {
          const buf = await file.arrayBuffer();
          // An .xlsx is a zip: refuse one that would inflate far beyond its size on disk
          // before ExcelJS expands it into memory. Legacy .xls is not a zip and is
          // rejected here too (ExcelJS cannot read it).
          const inflated = declaredUncompressedSize(buf);
          if (inflated === null) { alert("This file could not be read. Please save it as .xlsx or .csv and try again."); setParsing(false); return; }
          if (inflated > MAX_XLSX_UNCOMPRESSED_BYTES) { alert("This spreadsheet is too large to import. Remove unused sheets or rows and try again."); setParsing(false); return; }
          await wb.xlsx.load(buf);
        }
      } catch {
        alert("This file could not be read. Please save it as .xlsx or .csv and try again.");
        setParsing(false);
        return;
      }

      if (wb.worksheets.length > 50) { alert("This workbook has too many sheets (max 50)."); setParsing(false); return; }
      ws = wb.worksheets[0];
      if (!ws) { setParsing(false); return; }
      if (ws.rowCount - 1 > MAX_SHEET_ROWS) { alert(`File has too many rows (max ${MAX_SHEET_ROWS.toLocaleString("en-IN")}).`); setParsing(false); return; }
      if (ws.columnCount > MAX_SHEET_COLUMNS) { alert(`File has too many columns (max ${MAX_SHEET_COLUMNS}).`); setParsing(false); return; }
    }

    let headerRowIndex = 1;
    let maxDetectedFields = 0;
    let bestHeaders: string[] = [];

    const scanLimit = Math.min(ws.rowCount, 50);
    for (let i = 1; i <= scanLimit; i++) {
      const row = ws.getRow(i);
      const rowHeaders: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell: any) => rowHeaders.push(cellStr(cell.value)));

      let detectedCount = 0;
      rowHeaders.forEach(h => {
        if (detectField(h)) detectedCount++;
      });

      if (detectedCount > maxDetectedFields) {
        maxDetectedFields = detectedCount;
        headerRowIndex = i;
        bestHeaders = rowHeaders;
      }
    }

    if (maxDetectedFields < 2) {
      headerRowIndex = 1;
      bestHeaders = [];
      ws.getRow(1).eachCell({ includeEmpty: true }, (cell: any) => bestHeaders.push(cellStr(cell.value)));
    }

    const headers = bestHeaders;
    let colMap: Record<string, number> = {};
    const summaryMapping: Record<string, string> = {};

    if (userMapping) {
      for (const [header, field] of Object.entries(userMapping)) {
        if (field && field !== "ignore") {
          const idx = headers.indexOf(header);
          if (idx !== -1) colMap[field] = idx + 1;
          summaryMapping[field] = header;
        }
      }
      sessionStorage.setItem("import_file_name", file.name);
      sessionStorage.setItem("import_file_headers", JSON.stringify(headers));
      sessionStorage.setItem("import_column_mapping", JSON.stringify(userMapping));
      sessionStorage.setItem("import_column_mapping_applied", JSON.stringify(userMapping));
      // Everything downstream is rebuilt from this read of the sheet.
      removeImportKeys("import_review_state", "import_plan_mapping_applied", "import_unmapped_plans", "import_plan_mapping", "import_gym_plans", "import_temp_state");
      setUnmappedPlans([]);
      setPlanMapping({});
      setTempImportState(null);
    } else {
      colMap = buildColumnMap(headers);

      // Get samples from the row after the header
      const sampleRow = ws.getRow(headerRowIndex + 1);
      const samples: Record<string, string> = {};
      headers.forEach((h, i) => {
        samples[h] = cellStr(sampleRow.getCell(i + 1).value);
      });
      setFileSamples(samples);

      // Create initial mapping { fileHeader: dbField }
      let initialMapping: Record<string, string> = {};
      for (const [field, idx] of Object.entries(colMap)) {
        const header = headers[idx - 1];
        if (header) initialMapping[header] = field;
      }
      if (previousMapping && previousHeaders === JSON.stringify(headers)) {
        try { initialMapping = JSON.parse(previousMapping); } catch {}
      }

      setColumnMapping(initialMapping);
      setFileHeaders(headers);
      setTempFile(file);
      heldSheet = { file, ws };

      sessionStorage.setItem("import_file_name", file.name);
      sessionStorage.setItem("import_file_headers", JSON.stringify(headers));
      sessionStorage.setItem("import_file_samples", JSON.stringify(samples));
      sessionStorage.setItem("import_column_mapping", JSON.stringify(initialMapping));

      setParsing(false);
      // The URL names the step, so a reload or the step icons land where the owner was.
      goStep(2);
      return;
    }

    setParseStage(3);

    // Lets the progress screen paint: with a held sheet nothing above has yielded to the browser.
    await new Promise(resolve => setTimeout(resolve, 0));

    const parsed: ImportedRow[] = [];
    const planCounts: Record<string, number> = {};
    // A sheet repeats a handful of plan names over thousands of rows: read each name once.
    const planFacts = new Map<string, { plan: string; months: number | null }>();
    const today = todayIST();
    const hasStartCol = !!colMap.start_date;
    // A US-style sheet (02-27-2024) is read month first for the whole column, so 03-04-2024 in it is not misread.
    let dateOrder: DateOrder = "dmy";
    if (hasStartCol) {
      const rawDates: string[] = [];
      ws.eachRow({ includeEmpty: false }, (row: any, rowIndex: number) => {
        if (rowIndex > headerRowIndex) rawDates.push(getCol(row, colMap, "start_date"));
      });
      dateOrder = detectDateOrder(rawDates);
    }
    ws.eachRow({ includeEmpty: false }, (row: any, rowIndex: number) => {
      if (rowIndex <= headerRowIndex) return;
      const name = getCol(row, colMap, "name");
      const rawPhone = getCol(row, colMap, "phone");
      const phone = rawPhone.replace(/\D/g, "").slice(-10);
      const rawPlan = getCol(row, colMap, "plan");
      let facts = planFacts.get(rawPlan);
      if (!facts) {
        facts = { plan: normalizePlan(rawPlan || "monthly"), months: rawPlan ? recognizePlanMonths(rawPlan) : null };
        planFacts.set(rawPlan, facts);
      }
      const { plan, months: statedMonths } = facts;
      const rawCategory = getCol(row, colMap, "category");
      let category = rawCategory.toLowerCase().trim();
      if (!['strength', 'cardio', 'both'].includes(category)) category = 'both';
      const rawDate = getCol(row, colMap, "start_date");
      const rawAmount = getCol(row, colMap, "amount");
      const amount = String(normalizeAmount(rawAmount));
      const payment_mode = normalizePaymentMode(getCol(row, colMap, "payment_mode") || "cash");
      const gender = normalizeGender(getCol(row, colMap, "gender"));
      const age = normalizeAge(getCol(row, colMap, "age"));
      const date_of_birth = normalizeDob(getCol(row, colMap, "date_of_birth"));
      const rawArea = getCol(row, colMap, "area");
      const rawMemberNum = getCol(row, colMap, "member_number");
      const { number: member_number, original: legacy_member_id } = normalizeMemberNumber(rawMemberNum);

      // A blank or unreadable start date is never replaced by today: that would hand an
      // existing member a fresh full plan. The row is held back until the owner fixes it.
      const startResult = hasStartCol ? parseStartDate(rawDate, today, dateOrder) : null;
      const start_date = startResult ? (startResult.ok ? startResult.date : "") : today;
      const duration_months = statedMonths !== null && statedMonths !== monthsForPlan(plan) ? statedMonths : undefined;

      let _error = "";
      if (!name) _error = "Missing name";
      else if (phone && phone.length !== 10) _error = "Invalid phone";
      else if (startResult && !startResult.ok) _error = startResult.message;

      if (rawPlan) {
        const key = rawPlan.trim();
        planCounts[key] = (planCounts[key] ?? 0) + 1;
      }

      parsed.push({
        name,
        phone,
        plan,
        category,
        _rawPlan: rawPlan ? rawPlan.trim() : undefined,
        start_date,
        duration_months,
        _start_defaulted: hasStartCol ? undefined : true,
        _start_invalid: startResult && !startResult.ok ? true : undefined,
        amount,
        payment_mode,
        gender,
        age,
        date_of_birth,
        area: rawArea,
        member_number,
        legacy_member_id: legacy_member_id || undefined,
        _rowId: parsed.length,
        _status: !name || (startResult && !startResult.ok) ? "error" : "ok",
        _error
      });
    });

    heldSheet = null;

    // Loaded from the server (the Plans page's saved plans). A failure falls back to the built-in labels.
    let ownPlans: GymPlanChoice[] = [];
    try {
      const res = await plansRequest;
      ownPlans = res?.data?.plans ?? [];
      setPlansError(null);
    } catch (e) { setPlansError(e instanceof Error ? e.message : "Could not load your plans"); /* built-in labels still work */ }
    // With saved plans every name is confirmed by the owner; otherwise only those that state no duration.
    const unrecognizedCounts = Object.fromEntries(
      Object.entries(planCounts).filter(([name]) => ownPlans.length > 0 || !isRecognizedPlan(name)),
    );

    const unrecognizedGroups = groupPlanNames(unrecognizedCounts);
    if (unrecognizedGroups.length > 0) {
      setUnmappedPlans(unrecognizedGroups);
      const initialMapping: Record<string, string> = {};
      Object.keys(unrecognizedCounts).forEach(p => {
        if (ownPlans.length === 0) { initialMapping[p] = "monthly"; return; }
        // Suggestion only. "" stays visibly unresolved until the owner picks.
        const hit = suggestGymPlan(p, ownPlans);
        initialMapping[p] = hit ? gymChoiceValue(hit) : (nearestStandard(p) ?? "");
      });
      setPlanMapping(initialMapping);
      setGymPlans(ownPlans);
      sessionStorage.setItem("import_gym_plans", JSON.stringify(ownPlans));
      const tempState = {
        parsedRows: parsed,
        detectedColumns: summaryMapping,
        fileName: file.name,
      };
      setTempImportState(tempState);

      sessionStorage.setItem("import_unmapped_plans", JSON.stringify(unrecognizedGroups));
      sessionStorage.setItem("import_plan_mapping", JSON.stringify(initialMapping));
      sessionStorage.setItem("import_temp_state", JSON.stringify(tempState));
      removeImportKeys("import_rows", "import_rows_original");
      setHasRows(false);

      setParsing(false);
      // Without this the page stayed on step 2 whenever it had been opened as
      // ?step=2 (through the step icons), even though the plans were waiting.
      goStep(3);
      return;
    }

    setParseStage(4);
    const { rows: pipelineRows } = await runImportPipeline(parsed, {
      onStage: stage => { if (stage === "ids") setParseStage(5); },
    });

    proceedWithRows(pipelineRows, !!summaryMapping.member_number);
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) processFile(file);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  }

  function resetUpload() {
    clearImportStorage();
    setFileName("");
    setParseStage(0);
    setUnmappedPlans([]);
    setPlanMapping({});
    setTempImportState(null);
    setFileHeaders([]);
    setFileSamples({});
    setColumnMapping({});
    setTempFile(null);
    heldSheet = null;
    setNeedsFile(false);
    setHasRows(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
    goStep(1);
  }

  // Step icons: 1–3 are this page, so they switch instantly; 4 and 5 are other pages.
  function handleStepClick(step: 1 | 2 | 3 | 4 | 5 | 6) {
    if (step <= 3) goStep(step as 1 | 2 | 3, "push");
    else if (step === 4) leaveTo("/owner/import/review");
    else if (step === 5) leaveTo("/owner/import/edit");
  }

  // ── PARSING STATE ─────────────────────────────────────────────────────────
  if (parsing) {
    return (
      <div className="max-w-2xl mx-auto mt-12 space-y-6">
        <div className="card p-8 border border-slate-200 bg-surface shadow-xl rounded-3xl space-y-6">
          <div className="text-center">
            <div className="relative w-20 h-20 mx-auto mb-4">
              <div className="absolute inset-0 rounded-full border-4 border-brand-100" />
              <div className="absolute inset-0 rounded-full border-4 border-brand-500 border-t-transparent animate-spin" />
              <FileSpreadsheet className="absolute inset-0 m-auto w-8 h-8 text-brand-500" />
            </div>
            <h2 className="text-xl font-bold text-slate-800">Processing your file</h2>
            <p className="text-sm text-slate-400 mt-1">{fileName}</p>
          </div>

          <div className="space-y-3">
            {STAGES.map(stage => {
              const done = parseStage > stage.id;
              const active = parseStage === stage.id;
              return (
                <div key={stage.id} className={`flex items-center gap-4 p-3.5 rounded-xl transition-all ${active ? "bg-brand-50 border border-brand-200" : done ? "opacity-70" : "opacity-40"}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-sm ${done ? "bg-emerald-100" : active ? "bg-brand-100" : "bg-slate-200"}`}>
                    {done ? <Check className="w-4 h-4 text-emerald-600" /> : active ? <div className="w-3 h-3 rounded-full bg-brand-500 animate-pulse" /> : <span className="text-slate-400 text-xs">{stage.id}</span>}
                  </div>
                  <span className={`flex items-center gap-2 text-sm font-semibold ${active ? "text-brand-700" : done ? "text-slate-500" : "text-slate-400"}`}>
                    <stage.Icon className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                    {stage.label}
                  </span>
                  {active && <div className="ml-auto flex gap-1">{[0, 1, 2].map(i => <div key={i} className="w-1.5 h-1.5 bg-brand-400 rounded-full animate-bounce-dot" style={{ animationDelay: `${i * 0.2}s` }} />)}</div>}
                </div>
              );
            })}
          </div>

          <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
            <div 
              className="h-full bg-gradient-to-r from-brand-400 to-brand-600 rounded-full transition-all duration-700 ease-out" 
              style={{ width: `${Math.max(15, (parseStage / STAGES.length) * 100)}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  // Until the saved state is read back there is nothing true to draw: rendering a
  // step here showed the empty upload screen (or a false "all plans recognized")
  // for a frame every time the owner came back from a later step.
  if (!restored) {
    return (
      <div className="max-w-7xl mx-auto space-y-6">
        <WizardHeader currentStep={stepParam === "2" ? 2 : stepParam === "3" ? 3 : 1} />
        <div className="h-64 rounded-3xl skeleton" />
      </div>
    );
  }

  // ── COLUMN MAPPING (STEP 2) ───────────────────────────────────────────────
  if (view === 2 && fileHeaders.length > 0) {
    return (
      <div className="max-w-7xl mx-auto space-y-6">
        <WizardHeader currentStep={2} onStepClick={handleStepClick} />

        <Link href="/owner/members" className="flex items-center gap-1.5 text-sm font-bold text-slate-500 hover:text-slate-800 transition-colors w-fit">
          <ArrowLeft className="w-4 h-4" /> Back to Members
        </Link>

        <div className="text-center bg-surface border border-slate-200 rounded-2xl p-6 shadow-sm">
          <div className="w-16 h-16 bg-brand-50 border border-brand-200 rounded-2xl flex items-center justify-center mx-auto mb-3">
            <Shuffle className="w-8 h-8 text-brand-500" />
          </div>
          <h2 className="text-2xl font-bold text-slate-800">Map Columns</h2>
          <p className="text-sm text-slate-500 mt-1 max-w-lg mx-auto">
            We've auto-detected columns from your sheet. Review the mappings below and configure any unmatched columns before proceeding.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {fileHeaders.map((header) => {
            const sample = fileSamples[header];
            const mappedField = columnMapping[header];
            const isMapped = mappedField && mappedField !== "ignore";

            return (
              <div key={header} className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4 border rounded-2xl transition-all shadow-xs ${isMapped ? "border-brand-200 bg-brand-50" : "border-slate-200 bg-surface"}`}>
                <div className="flex flex-col gap-0.5 sm:flex-1 min-w-0">
                  <span className="text-sm font-bold text-slate-800 truncate">
                    {header}
                  </span>
                  {sample && (
                    <span className="text-xs text-slate-400 truncate font-mono">
                      Sample: {sample}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  <span className="text-slate-400 font-bold hidden sm:inline">→</span>
                  <select
                    value={columnMapping[header] || ""}
                    onChange={(e) => {
                      const updated = { ...columnMapping, [header]: e.target.value };
                      setColumnMapping(updated);
                      sessionStorage.setItem("import_column_mapping", JSON.stringify(updated));
                    }}
                    aria-label={`Field for ${header}`}
                    className="w-full sm:w-auto px-3 py-2.5 sm:py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 bg-surface text-slate-700 font-bold min-w-[160px]"
                  >
                    <option value="">Don't import this field</option>
                    <optgroup label="Required Fields">
                      {EXPECTED_COLUMNS.filter(c => c.required).map(col => {
                        const alreadyMapped = Object.entries(columnMapping).some(([h, f]) => f === col.key && h !== header);
                        return (
                          <option key={col.key} value={col.key} disabled={alreadyMapped}>
                            {col.label} * {alreadyMapped ? "(already mapped)" : ""}
                          </option>
                        );
                      })}
                    </optgroup>
                    <optgroup label="Optional Fields">
                      {EXPECTED_COLUMNS.filter(c => !c.required).map(col => {
                        const alreadyMapped = Object.entries(columnMapping).some(([h, f]) => f === col.key && h !== header);
                        return (
                          <option key={col.key} value={col.key} disabled={alreadyMapped}>
                            {col.label} {alreadyMapped ? "(already mapped)" : ""}
                          </option>
                        );
                      })}
                    </optgroup>
                  </select>
                </div>
              </div>
            );
          })}
        </div>

        {needsFile && importLimit?.maxRows !== 0 && (
          <div role="alert" className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-amber-50 border border-amber-200 rounded-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm font-semibold text-amber-800">
                Please choose {fileName ? <span className="font-extrabold">{fileName}</span> : "your file"} again. The page was reloaded, and your browser does not keep the file itself. Your column choices are saved.
              </p>
            </div>
            <label className="btn-primary cursor-pointer text-sm font-bold px-6 py-2.5 rounded-xl whitespace-nowrap text-center w-full sm:w-auto flex-shrink-0">
              Choose file
              <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFile} className="hidden" />
            </label>
          </div>
        )}

        <div className="bg-surface border border-slate-200 p-4 rounded-2xl shadow-xs">
          <button
            onClick={() => {
              const mappedDbFields = Object.values(columnMapping);
              const missingRequired = EXPECTED_COLUMNS.filter(c => c.required && !mappedDbFields.includes(c.key));

              if (missingRequired.length > 0) {
                alert(`Please map all required fields: ${missingRequired.map(c => c.label).join(", ")}`);
                return;
              }

              if (tempFile) {
                processFile(tempFile, columnMapping);
                return;
              }
              // No file in memory (the page was reloaded). If the list was already
              // built from exactly these column choices there is nothing to redo;
              // otherwise the sheet has to be chosen again — it cannot be re-read.
              const applied = sessionStorage.getItem("import_column_mapping_applied");
              const built = !!sessionStorage.getItem("import_rows") || !!sessionStorage.getItem("import_temp_state");
              if (built && applied !== null && sameJson(JSON.parse(applied), columnMapping)) {
                goStep(3, "push");
              } else {
                setNeedsFile(true);
              }
            }}
            className="btn-primary flex items-center justify-center gap-2 group relative overflow-hidden w-full py-3"
          >
            <span className="relative z-10 flex items-center gap-2 font-bold text-sm">
              Process File & Start Imports <ArrowRight className="w-4 h-4" />
            </span>
            <span className="absolute inset-0 bg-white/10 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-500 skew-x-12" />
          </button>
        </div>
      </div>
    );
  }

  // ── UNMAPPED PLANS MAPPING (STEP 3) ───────────────────────────────────────
  if (view === 3) {
    return (
      <section className="max-w-7xl mx-auto space-y-6">
        <WizardHeader currentStep={3} onStepClick={handleStepClick} />
        <Link href="/owner/members" className="flex items-center gap-1.5 text-sm font-bold text-slate-400 hover:text-slate-700 transition-colors w-fit">
          <ArrowLeft className="w-4 h-4" /> Back to Members
        </Link>
        <div className="text-center bg-surface border border-slate-200 rounded-2xl p-6 shadow-sm">
          <div className="w-16 h-16 bg-brand-50 border border-brand-200 rounded-2xl flex items-center justify-center mx-auto mb-3">
            <Shuffle className="w-8 h-8 text-brand-500" />
          </div>
          <h2 className="text-2xl font-bold text-slate-800">Map Unrecognized Memberships</h2>
          <p className="text-sm text-slate-500 mt-1 max-w-lg mx-auto">
            {gymPlans.length > 0
              ? "Choose which of your plans each value in your file belongs to. Spellings of the same name are grouped together, so choose once for each. The plan decides the length, so the end date counts from each member's start date."
              : "These plan names in your file do not say how long they run. Spellings of the same name are grouped together, so choose a duration once for each."}
          </p>
        </div>

        {unmappedPlans.length === 0 ? (
          <div className="text-center bg-surface border border-slate-200 rounded-2xl p-8 shadow-sm space-y-4">
            <div className="w-16 h-16 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <Check className="w-8 h-8 text-emerald-600" />
            </div>
            <h2 className="text-xl font-bold text-slate-800">All Plan Durations Recognized</h2>
            <p className="text-sm text-slate-500 max-w-lg mx-auto">
              All membership plan names in your file were automatically recognized. No extra plan mapping needed.
            </p>
            <button
              type="button"
              onClick={() => leaveTo("/owner/import/edit")}
              className="btn-primary inline-flex items-center gap-2 px-6 py-3 text-sm font-bold rounded-xl"
            >
              Proceed to Preview <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {unmappedPlans.map((group) => {
                const others = group.variants.slice(1);
                return (
                  <div key={group.label} className="flex flex-col justify-between gap-3 p-4 bg-surface border border-slate-200 rounded-2xl shadow-sm">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-700 bg-slate-100 border border-slate-200 px-3.5 py-2 rounded-xl break-words min-w-0">
                          {group.label}
                        </span>
                        <span className="text-xs font-semibold text-slate-400 whitespace-nowrap flex-shrink-0">
                          {group.count} {group.count === 1 ? "member" : "members"}
                        </span>
                      </div>
                      {others.length > 0 && (
                        <p className="text-xs text-slate-500 mt-2">
                          Also written as{" "}
                          <span className="font-semibold text-slate-600">{others.map(v => v.raw).join(", ")}</span>
                          {" · "}
                          <button
                            type="button"
                            onClick={() => {
                              const updated = unmappedPlans.flatMap(g => g === group
                                ? g.variants.map(v => ({ label: v.raw, variants: [v], count: v.count }))
                                : [g]);
                              setUnmappedPlans(updated);
                              sessionStorage.setItem("import_unmapped_plans", JSON.stringify(updated));
                            }}
                            className="font-bold text-left text-brand-600 hover:text-brand-700"
                          >
                            Not the same? Separate
                          </button>
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`Duration for ${group.label}`}
                        value={planMapping[group.label] ?? (gymPlans.length > 0 ? "" : "monthly")}
                        onChange={(e) => {
                          const nextPlanMap = {
                            ...planMapping,
                            ...Object.fromEntries(group.variants.map(v => [v.raw, e.target.value])),
                          };
                          setPlanMapping(nextPlanMap);
                          sessionStorage.setItem("import_plan_mapping", JSON.stringify(nextPlanMap));
                        }}
                        className="flex-1 min-w-0 px-3 py-2.5 sm:py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 bg-surface text-slate-700 font-bold"
                      >
                        {gymPlans.length > 0 && <option value="" disabled>Choose a plan</option>}
                        {gymPlans.length > 0 && (
                          <optgroup label="Your plans">
                            {gymPlans.map(p => (
                              <option key={gymChoiceValue(p)} value={gymChoiceValue(p)}>
                                {gymPlanLabel(p)} · {p.months} {p.months === 1 ? "month" : "months"} · ₹{p.price}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label={gymPlans.length > 0 ? "Standard length only" : "Duration"}>
                          <option value="monthly">Monthly (1 Month)</option>
                          <option value="quarterly">Quarterly (3 Months)</option>
                          <option value="annual">Annual (1 Year)</option>
                        </optgroup>
                      </select>
                      {gymPlans.length > 0 && !planMapping[group.label] && (
                        <span className="text-xs font-bold text-amber-600 whitespace-nowrap">Not linked yet</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="bg-surface border border-slate-200 p-4 rounded-2xl shadow-xs space-y-3">
              {hasRows && (
                <p className="text-xs font-semibold text-slate-500 text-center">
                  Changing a duration here rebuilds the member list, so edits made in the later steps are reset. Leave them as they are to keep your edits.
                </p>
              )}
              <p className="text-xs text-slate-500 text-center">
                {plansError ? `We could not load your saved plans (${plansError}). Reload this page to try again. ` : gymPlans.length > 0 ? "Missing a plan? " : "You have not saved any plans yet. "}
                <Link href="/owner/plans" className="font-bold text-brand-600 hover:text-brand-700">
                  {gymPlans.length > 0 ? "Manage your plans" : "Add your plans"}
                </Link>
                {gymPlans.length > 0 ? ", then upload the file again." : " to link them here next time."}
              </p>
              <button
                onClick={applyPlanMappingAndProceed}
                disabled={gymPlans.length > 0 && unmappedPlans.some(g => g.variants.some(v => !planMapping[v.raw]))}
                className="btn-primary disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 group relative overflow-hidden w-full py-3"
              >
                <span className="relative z-10 flex items-center gap-2 font-bold text-sm">
                  Confirm & Proceed <ArrowRight className="w-4 h-4" />
                </span>
                <span className="absolute inset-0 bg-white/10 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-500 skew-x-12" />
              </button>
            </div>
          </>
        )}
      </section>
    );
  }

  // ── UPLOAD STATE (STEP 1 default) ────────────────────────────────────────
  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Wizard Header */}
      <WizardHeader key={fileName || "no-file"} currentStep={1} onStepClick={handleStepClick} />

      {/* Back link */}
      <Link href="/owner/members" className="flex items-center gap-1.5 text-sm font-bold text-slate-500 hover:text-slate-800 transition-colors w-fit">
        <ArrowLeft className="w-4 h-4" /> Back to Members
      </Link>

      {/* Active File Preserved Banner */}
      {fileName && (
        <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500 text-white flex items-center justify-center font-bold text-lg shadow-sm flex-shrink-0">
              ✓
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">
                Active File Loaded: <span className="text-emerald-700 font-extrabold">{fileName}</span>
              </p>
              <p className="text-xs text-slate-500 font-semibold mt-0.5">
                All your mapped columns and edits are stored. You can click any step icon in the header above to switch steps without losing data.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetUpload}
            className="text-xs font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 px-4 py-2.5 rounded-xl transition-colors whitespace-nowrap"
          >
            Clear & Upload New File
          </button>
        </div>
      )}

      {/* Info Banner Container mirroring image */}
      <div className="bg-brand-50/40 border border-brand-100/80 rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2.5 text-brand-800">
          <Upload className="w-5 h-5" />
          <h3 className="text-sm font-extrabold tracking-tight">Upload Your Members File</h3>
        </div>
        <p className="text-xs text-slate-500 font-semibold leading-relaxed">
          We support CSV and Excel files. Your data is processed securely and never leaves your browser until you confirm the import.
        </p>
        <div className="pt-2 border-t border-brand-100/50">
          <p className="text-xs font-bold text-brand-900 mb-2">Your file should include:</p>
          <ul className="space-y-1.5 text-xs text-slate-600 font-semibold">
            <li className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 bg-brand-500 rounded-full" />
              <span><strong className="text-brand-700">Required:</strong> Name, Phone, Plan Name, Start Date</span>
            </li>
            <li className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 bg-brand-500 rounded-full" />
              <span><strong className="text-slate-700">Optional:</strong> Email, DOB, Gender, Address, Emergency Contact, Fees, etc.</span>
            </li>
            <li className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 bg-brand-500 rounded-full" />
              <span><strong className="text-slate-700">Format:</strong> First row should contain column headers</span>
            </li>
          </ul>
        </div>
      </div>

      {importLimit && (
        <PlanNotice
          tone="warning"
          message={
            importLimit.maxRows === 0
              ? `Your gym has reached the ${PLAN_MEMBER_LIMIT}-member limit of your plan. Upgrade to a paid plan to import more members.`
              : `Your plan allows ${PLAN_MEMBER_LIMIT} members in total. You can import ${importLimit.maxRows} more.`
          }
          action={{ href: "/owner/subscription", label: "Upgrade to a paid plan" }}
        />
      )}

      {/* Plan reminder: a centred popup over a blurred page, portalled so AppShell does not clip it. */}
      {planTip === 'shown' && createPortal(
        <div
          className="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-ink-900/40 p-4 backdrop-blur-sm"
          onClick={() => setPlanTip('hidden')}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="plan-tip-title"
            className="w-full max-w-md rounded-2xl border border-surface-border bg-surface-card p-6 shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 id="plan-tip-title" className="text-base font-bold text-slate-900">Update your plans first</h2>
              </div>
              <button
                type="button"
                onClick={() => setPlanTip('hidden')}
                aria-label="Close"
                className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Before you import, update all of your existing membership plans so every member&apos;s plan is matched smoothly.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <Link
                href="/owner/plans"
                className="flex min-h-[44px] w-full items-center justify-center whitespace-nowrap rounded-xl bg-brand-500 px-4 text-sm font-bold text-white hover:bg-brand-600"
              >
                Update my plans
              </Link>
              <button
                type="button"
                onClick={() => { setPlanTip('done'); fileInputRef.current?.click(); }}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-200 bg-surface px-4 py-2 text-center text-sm font-bold text-slate-700 hover:border-brand-400 sm:whitespace-nowrap"
              >
                My plans are up to date. Choose file
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Drag & Drop Upload Zone. Hidden when the plan is full so no file can be chosen
          (the server still enforces the cap; this is convenience). */}
      {importLimit?.maxRows !== 0 && (
      <label
        onClick={e => { if (planTip === 'hidden') { e.preventDefault(); setPlanTip('shown'); } }}
        onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center gap-6 py-20 px-8 border-2 border-dashed rounded-3xl cursor-pointer transition-all bg-surface min-h-[380px] shadow-sm ${
          isDragging ? "border-brand-500 bg-brand-50/30 scale-[1.01] shadow-lg shadow-brand-500/5" : "border-slate-200 hover:border-brand-400 hover:bg-brand-50/5"
        }`}
      >
        <div className={`w-16 h-16 rounded-full flex items-center justify-center transition-all shadow-md ${isDragging ? "bg-brand-100 text-brand-600 shadow-brand-200 animate-pulse" : "bg-brand-500 text-white shadow-brand-500/20 shadow-lg"}`}>
          <Upload className="w-6 h-6" />
        </div>
        <div className="text-center space-y-1.5">
          <p className="text-lg font-extrabold text-slate-800 tracking-tight">{isDragging ? "Drop the file here!" : "Drag & Drop your file here"}</p>
          <p className="text-xs text-slate-400 font-semibold">or <span className="text-brand-600 font-bold hover:underline">click to browse computer</span></p>
        </div>
        <div className="border-t border-slate-200 pt-4 w-full max-w-xs text-center">
          <p className="text-[11px] text-slate-400 font-semibold">Supports CSV, XLS, XLSX formats &bull; Up to 10MB</p>
        </div>
        <input ref={fileInputRef} type="file" accept=".csv,.xlsx,.xls" onChange={handleFile} className="hidden" />
      </label>
      )}
    </div>
  );
}
