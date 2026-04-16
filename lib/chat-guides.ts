import type { SourceReference } from "@/lib/types";

export type ThreadGuideMethod = {
  key: "add-single" | "add-multiple" | "csv" | "invite-link" | "add-yourself";
  title: string;
  speedLabel: string;
  summary: string;
  goodFor: string;
  tradeoff: string;
  steps: string[];
};

export type ThreadGuide = {
  intent: "add-client";
  title: string;
  articleTitle: string;
  articleUrl: string;
  recommendationReason: string;
  recommendedMethodKey: ThreadGuideMethod["key"];
  methods: ThreadGuideMethod[];
  placeholderDraft: {
    firstName: string;
    lastName: string;
    email: string;
    clientType: "online" | "in_person" | "hybrid";
  };
};

export const DEFAULT_PLACEHOLDER_CLIENT = {
  firstName: "First Name",
  lastName: "Last Name",
  email: "client@email.com",
  clientType: "online" as const
};

export function buildThreadGuide(
  question: string,
  sources: SourceReference[]
): ThreadGuide | undefined {
  const normalizedQuestion = question.toLowerCase();
  const addClientArticle = sources.find((source) => source.url.includes("/2836186-add-a-client"));

  if (!addClientArticle && !normalizedQuestion.includes("add client")) {
    return undefined;
  }

  const methods: ThreadGuideMethod[] = [
    {
      key: "add-single",
      title: "Cach 1: Add Single Client",
      speedLabel: "Nhanh nhat",
      summary: "Mo Add Client, dien 3 field co ban, review, roi moi Invite.",
      goodFor: "1 client demo, can huong dan tung buoc, it click nhat cho placeholder.",
      tradeoff: "Van la thao tac thu cong tung client.",
      steps: [
        "Mo All Clients.",
        "Bam Add Client.",
        "Chon Online, dien first name, last name, email.",
        "Review form truoc khi bam Invite."
      ]
    },
    {
      key: "add-multiple",
      title: "Cach 2: Add Multiple Clients",
      speedLabel: "Nhanh khi nhieu client",
      summary: "Them mot luc nhieu client tu popup Add Multiple Clients.",
      goodFor: "Seed demo data hang loat ma khong can CSV.",
      tradeoff: "UI phuc tap hon, khong phai easiest path cho 1 client."
    ,
      steps: [
        "Mo All Clients.",
        "Mo menu Add Client.",
        "Chon Add Multiple Clients.",
        "Nhap nhieu client trong cung mot flow."
      ]
    },
    {
      key: "csv",
      title: "Cach 3: CSV Upload",
      speedLabel: "Nhanh nhat khi seed so luong lon",
      summary: "Upload CSV de add nhieu client trong mot lan.",
      goodFor: "Demo dataset lon, migration, setup hang loat.",
      tradeoff: "Can chuan bi file truoc, khong phai cach de huong dan nguoi moi nhanh nhat."
    ,
      steps: [
        "Tai CSV template.",
        "Dien first name, last name, email, category, send invite.",
        "Upload file.",
        "Review va Add Clients."
      ]
    },
    {
      key: "invite-link",
      title: "Cach 4: Public Invite Link",
      speedLabel: "Nhanh cho self-serve onboarding",
      summary: "Client tu dang ky bang invite link, khong can manual add truoc.",
      goodFor: "Onboarding thuc te, package signup, social link.",
      tradeoff: "Khong phai cach tot nhat de chi tay tung buoc trong web app."
    ,
      steps: [
        "Lay invite link tren Client List.",
        "Share link cho client.",
        "Client tu sign up.",
        "Workspace xu ly activate hoac waiting activation."
      ]
    },
    {
      key: "add-yourself",
      title: "Shortcut: Add yourself",
      speedLabel: "Mot click",
      summary: "Shortcut tao nhanh mot client dua tren account hien tai.",
      goodFor: "Quick start checklist.",
      tradeoff: "Khong hop voi demo placeholder generic cho user moi."
    ,
      steps: [
        "Dung button Add yourself trong checklist.",
        "He thong tao client tu account hien tai."
      ]
    }
  ];

  return {
    intent: "add-client",
    title: "Add Client Guide",
    articleTitle: addClientArticle?.title ?? "Add a client",
    articleUrl: addClientArticle?.url ?? "https://help.everfit.io/en/articles/2836186-add-a-client",
    recommendationReason:
      "AI pick Cach 1 vi day la duong ngan nhat, de giai thich nhat, it click nhat cho 1 demo client, va khong can CSV hay invite link setup.",
    recommendedMethodKey: "add-single",
    methods,
    placeholderDraft: DEFAULT_PLACEHOLDER_CLIENT
  };
}
