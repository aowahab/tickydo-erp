"use strict";

function examDraftTemplate({ category, language, points }) {
  if (language === "Bangla") {
    return {
      kind: "written", category, points,
      prompt: "একটি কাল্পনিক পরিস্থিতিতে “" + category + "” বিষয়ে আপনি কী পদক্ষেপ নেবেন? ধাপ, যাচাইয়ের প্রমাণ এবং সিদ্ধান্ত লিখুন।",
      rubric: "মোট " + points + " নম্বর। প্রাসঙ্গিক ধাপ, যাচাইযোগ্য প্রমাণ এবং যুক্তিসঙ্গত সিদ্ধান্তের ভিত্তিতে নম্বর দিন। জমা দেওয়ার আগে নম্বর বণ্টন ও প্রত্যাশিত প্রমাণ নির্দিষ্ট করুন।",
    };
  }
  return {
    kind: "written", category, points,
    prompt: "For a fictional situation involving “" + category + "”, describe your steps, the evidence you would check, and your conclusion.",
    rubric: "Award up to " + points + " points for relevant steps, verifiable evidence, and a reasoned conclusion. Specify the points and expected evidence before submitting.",
  };
}

if (typeof module !== "undefined") module.exports = examDraftTemplate;
