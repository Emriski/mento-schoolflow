// SchoolFlow Support Knowledge Base
// Grounding articles injected into Gemini's systemInstruction based on the
// user's conversation and current portal/tab so support answers always match
// SchoolFlow's exact buttons, workflows, and pricing rules.
//
// To "train" the chatbot on new questions, simply add another entry to
// SCHOOLFLOW_SUPPORT_KB below with id, title, portals, keywords, and answer.

export const SCHOOLFLOW_SUPPORT_KB = [
  {
    id: "setup-school",
    title: "Setting up a new school workspace (First Administrator)",
    portals: ["support", "staff"],
    keywords: [
      "set up",
      "setup",
      "create school",
      "new school",
      "first admin",
      "register school",
      "onboard",
      "workspace",
      "get started",
      "start a school",
    ],
    answer: [
      "1. Open the Staff Portal (/portal.html) and click the **Create account** tab.",
      "2. Under 'How are you joining SchoolFlow?', select **New School Admin** (includes a 14-day free trial).",
      "3. Enter your **Full name**, **Email address**, and a **Password** (at least 8 characters), then click **Create staff account**.",
      "4. If prompted, open the confirmation email sent to your inbox (check Spam/Junk too), then return and sign in.",
      "5. On the **Set up your school** screen, enter your **School name** and **Your full name**, then click **Create school workspace**.",
      "6. Recommended first steps once inside: create classes in **Classes & students**, invite teachers in **Staff & invitations**, add students or share your public admission link from **Admissions**, and customize your report card header in **Results & report cards**.",
    ].join("\n"),
  },
  {
    id: "accept-teacher-invite",
    title: "Accepting a Teacher or Headteacher staff invitation",
    portals: ["support", "staff"],
    keywords: [
      "invite",
      "invitation",
      "teacher",
      "headteacher",
      "head teacher",
      "staff invite",
      "join school",
      "accept",
      "invited",
      "cannot accept",
    ],
    answer: [
      "Teachers and invited staff use SchoolFlow **100% free** once invited by their school.",
      "1. First, the school administrator must send an invite to the teacher's exact email from the **Staff & invitations** tab.",
      "2. Open the Staff Portal (/portal.html) and click **Create account**.",
      "3. Select **Invited Teacher / Staff** (do NOT select New School Admin).",
      "4. Enter your **Full name**, the **exact email address** the school invited, and a password (8+ characters), then click **Create staff account**.",
      "5. Confirm your email if prompted, then sign in. If you land on the setup screen, enter your full name and click **Accept staff invitation**.",
      "Troubleshooting: If accepting fails, verify there are no typos or extra spaces in the email, confirm the admin's invite is still pending in **Staff & invitations**, and make sure you did not sign up with a different personal email.",
    ].join("\n"),
  },
  {
    id: "troubleshoot-signin",
    title: "Troubleshooting sign-in, password reset, and loading issues",
    portals: ["support", "staff", "parent"],
    keywords: [
      "sign in",
      "signin",
      "login",
      "log in",
      "password",
      "forgot",
      "reset",
      "locked",
      "can't log",
      "cannot sign",
      "error",
      "email confirm",
      "verify email",
      "retry",
      "wrong portal",
    ],
    answer: [
      "Walk through these checks step by step:",
      "1. **Check the right portal:** Administrators, Headteachers, and Teachers must sign in at **Staff Portal (/portal.html)**. Parents and guardians must sign in at **Parent Portal (/parent.html)**.",
      "2. **Email confirmation:** Newly created accounts must click the verification link sent to their email (check Spam/Promotions folders) before signing in.",
      "3. **Forgot password:** Enter your email address, click **Forgot password?**, open the reset link from your inbox, and choose a new password of at least **8 characters**.",
      "4. **Wrong credentials or typo:** Use the **Show** button beside the password field to check for caps-lock or stray spaces in your email.",
      "5. **Connection or loading error:** Check the **Online / Offline** indicator in the top bar. If your session is active but the workspace timed out, click **Retry loading workspace** without signing in again.",
    ].join("\n"),
  },
  {
    id: "parent-account-linking",
    title: "Parent Portal registration and linking to a child",
    portals: ["support", "parent", "staff", "apply"],
    keywords: [
      "parent",
      "guardian",
      "link child",
      "linked",
      "no children",
      "parent portal",
      "mother",
      "father",
      "family",
    ],
    answer: [
      "Parent Portal access is **100% free forever** for parents and guardians.",
      "1. Open the **Parent Portal (/parent.html)** and create an account using the **exact email address** registered on your child's guardian record at the school.",
      "2. Verify your email from your inbox and sign in.",
      "3. If the dashboard says *No children are linked yet*, ask the school administrator to open the **Parent accounts** tab in the Staff Portal, confirm your email matches the student's guardian record, and link/verify your parent account.",
      "4. Once linked, parents automatically see live attendance, academic results, weekly timetable & homework, school fee balances, and direct school messages.",
    ].join("\n"),
  },
  {
    id: "pricing-billing",
    title: "SchoolFlow pricing, free trial, and subscription billing",
    portals: ["support", "staff", "parent", "apply"],
    keywords: [
      "price",
      "pricing",
      "cost",
      "pay",
      "payment",
      "billing",
      "subscription",
      "trial",
      "free",
      "naira",
      "paystack",
      "transfer",
      "plan",
    ],
    answer: [
      "- **Who pays:** Only **schools** pay for a SchoolFlow subscription.",
      "- **Free for parents & teachers:** Parents use the Parent Portal **100% free**, and Teachers/Staff invited by a school use SchoolFlow **100% free**.",
      "- **School plans:** Every new school starts with a **14-day free trial**, then **₦10,000/month** or **₦70,000/year**.",
      "- **How schools pay:** Administrators open **Subscription & Billing** in the Staff Portal and pay either via **Paystack card checkout** (instant activation) or **Bank Transfer** (submit transfer reference for platform approval).",
    ].join("\n"),
  },
  {
    id: "qr-attendance-scanner",
    title: "QR Code Attendance Scanner and Printable Student QR Badges",
    portals: ["support", "staff"],
    keywords: [
      "qr",
      "badge",
      "scan",
      "scanner",
      "camera",
      "barcode",
      "attendance",
      "roll call",
      "present",
      "late",
      "print badge",
    ],
    answer: [
      "SchoolFlow includes a built-in zero-cost QR attendance scanner and badge printer:",
      "1. Go to the **Attendance** tab and choose your **Class** and **Date**.",
      "2. Click **Print QR badges** to generate unique scannable badges (`SF1:<student-id>`) for every active student in the class, then click **Print / Save PDF badges** to print and laminate.",
      "3. Click **Scan QR badge** to open the scanner. Choose **Mark Present** or **Mark Late**, then point the camera at each student's badge.",
      "4. **Fallbacks:** If a device has no camera or camera permission is blocked, use **Scan from photo** or type/scan the student's Admission ID or `SF1` code into the input bar (works with handheld USB barcode/QR scanners too).",
      "5. **Troubleshooting camera:** Ensure your browser allows camera access for the site. Wrong-class badges trigger a warning so you never accidentally mark a student in the wrong register.",
    ].join("\n"),
  },
  {
    id: "offline-attendance-queue",
    title: "Working offline, Network Status Indicator, and syncing queued attendance",
    portals: ["support", "staff", "parent"],
    keywords: [
      "offline",
      "internet",
      "network",
      "sync",
      "queue",
      "queued",
      "signal",
      "connection",
      "wifi",
      "data",
    ],
    answer: [
      "- The **Network Status Indicator** in the top bar shows whether you are **Online**, **Offline**, or **Syncing** (along with the number of queued attendance marks).",
      "- If your internet drops while taking attendance (manually or with the **QR badge scanner**), marks are saved safely on your device in the local offline queue.",
      "- As soon as internet returns, SchoolFlow syncs queued marks automatically and shows a confirmation toast. You can also click the topbar status badge or **Sync queued marks** to sync manually.",
    ].join("\n"),
  },
  {
    id: "online-admissions",
    title: "Online Student Admissions link and application steps",
    portals: ["support", "staff", "apply", "parent"],
    keywords: [
      "admission",
      "admissions",
      "apply",
      "application",
      "enroll",
      "enrol",
      "reference",
      "new student",
      "intake",
      "booking",
    ],
    answer: [
      "**For parents applying online (/apply.html):**",
      "1. Open the school's official admission link.",
      "2. Fill in the **Student full name**, select the **Class applying for**, optional **Date of birth**, **Parent / Guardian full name**, **Phone/WhatsApp**, and optional **Email** (recommended so your free Parent Portal invite is ready).",
      "3. Click **Submit Admission Application** to receive an instant **Application Reference** code.",
      "4. Save the reference code. Once the school office reviews and approves the admission, you can track attendance, results, timetable, and fees free on `/parent.html`.",
      "**For school admins:** Copy your school's admission link from the **Admissions** tab, share it with prospective families, and review/admit incoming applications right inside **Admissions**.",
    ].join("\n"),
  },
  {
    id: "results-report-cards",
    title: "Results entry, class broadsheets, and branded report cards",
    portals: ["support", "staff", "parent"],
    keywords: [
      "result",
      "results",
      "report card",
      "grade",
      "score",
      "ca",
      "exam",
      "broadsheet",
      "pdf",
      "print report",
      "logo",
      "remark",
    ],
    answer: [
      "1. Open **Results & report cards** in the Staff Portal to enter CA1/CA2 and Exam scores, affective/psychomotor ratings, and teacher remarks.",
      "2. Admins can customize the school crest/logo, brand colors, template style (Classic, Modern, Minimal, Framed), motto, address, and signature labels under the **Report card branding** panel.",
      "3. Select a student, academic year, and term, click **Generate report card**, and use **Print / Save as PDF** (or **Print / PDF all class report cards** for the entire class).",
      "4. Parents can view published term results and score trend charts in the **Academic results** tab of `/parent.html`.",
    ].join("\n"),
  },
  {
    id: "timetable-homework",
    title: "Class Timetable and Homework Board",
    portals: ["support", "staff", "parent"],
    keywords: [
      "timetable",
      "schedule",
      "period",
      "homework",
      "assignment",
      "classwork",
      "due date",
      "academics",
    ],
    answer: [
      "- Staff open **Class timetable & homework** in the Staff Portal, choose a class, and add Monday–Friday timetable periods or post homework assignments with subject, title, due date, and instructions.",
      "- Parents automatically see their linked children's weekly timetable and active homework inside the **Timetable & Homework** tab of `/parent.html`.",
    ].join("\n"),
  },
  {
    id: "fees-finance",
    title: "School fees, bank transfer proofs, and finance ledger",
    portals: ["support", "staff", "parent"],
    keywords: [
      "fee",
      "fees",
      "tuition",
      "receipt",
      "proof",
      "bank transfer",
      "balance",
      "debt",
      "finance",
      "expense",
      "payroll",
      "ledger",
    ],
    answer: [
      "- **School fees (Admin):** Open **School fees** to assign term fee bills, record cash/transfer payments, print receipts, and track unpaid or part-paid balances.",
      "- **Parent transfer proofs:** Parents view their fee balances in `/parent.html` (**School fees**) and upload bank transfer proof/references at zero transaction fee for the school office to verify.",
      "- **Finance ledger:** School admins track collections, other income, expenses, payroll, and audit summaries in the **Finance** tab.",
    ].join("\n"),
  },
  {
    id: "csv-exports-pwa",
    title: "CSV exports and installing SchoolFlow as an app (PWA)",
    portals: ["support", "staff", "parent"],
    keywords: [
      "csv",
      "excel",
      "spreadsheet",
      "export",
      "download",
      "install",
      "app",
      "pwa",
      "mobile",
      "phone",
      "android",
      "iphone",
    ],
    answer: [
      "- **CSV Export:** Export attendance records and performance/student tables to CSV (Excel-compatible) using the **Export CSV** buttons in the **Dashboard** or **Attendance reports** tabs.",
      "- **Install as an App:** Click **Install App** in the top bar (or use your mobile browser's *Add to Home Screen* menu) to install SchoolFlow on Android, iPhone, or desktop for quick full-screen access.",
    ].join("\n"),
  },
];

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

export function selectRelevantKnowledge({
  messages = [],
  portal = "support",
  context = {},
  maxArticles = 5,
} = {}) {
  // Combine recent user messages + current screen/tab context so multi-turn follow-ups stay grounded
  const recentUserText = (Array.isArray(messages) ? messages : [])
    .filter((m) => m?.role === "user" && typeof m?.text === "string")
    .slice(-4)
    .map((m) => m.text)
    .join(" ")
    .toLowerCase();

  const contextHints = [
    context?.activeTab || "",
    context?.activeTabLabel || "",
    context?.screen || "",
    context?.page || "",
  ]
    .join(" ")
    .toLowerCase();

  const combinedText = `${recentUserText} ${contextHints}`;
  const tokens = new Set(tokenize(combinedText));

  const scored = SCHOOLFLOW_SUPPORT_KB.map((article) => {
    let score = 0;
    if (article.portals.includes(portal)) score += 2;

    for (const kw of article.keywords) {
      const lowerKw = kw.toLowerCase();
      if (lowerKw.includes(" ")) {
        if (combinedText.includes(lowerKw)) score += 6;
      } else {
        if (tokens.has(lowerKw)) score += 4;
        else if (recentUserText.includes(lowerKw)) score += 2;
      }
    }

    // Boost screen-specific onboarding/auth guides when visitor is not signed in yet
    if (portal === "support") {
      if (
        article.id === "setup-school" ||
        article.id === "accept-teacher-invite" ||
        article.id === "troubleshoot-signin"
      ) {
        score += 1.5;
      }
    }
    if (portal === "apply" && article.id === "online-admissions") {
      score += 8;
    }

    return { article, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const picked = scored.slice(0, maxArticles).map((x) => x.article);

  const directory = SCHOOLFLOW_SUPPORT_KB.map((a) => a.title).join("; ");
  const sections = picked
    .map((a) => `### ${a.title}\n${a.answer}`)
    .join("\n\n");

  return [
    "VERIFIED SCHOOLFLOW PRODUCT KNOWLEDGE BASE (use these exact button names, paths, and steps; never invent menus or policies that contradict this guide):",
    sections,
    `Other topics available in SchoolFlow if the user asks: ${directory}.`,
  ].join("\n\n");
}
