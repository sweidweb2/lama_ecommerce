"use client";

import { useRouter } from "next/navigation";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AdminFormDialog } from "@/components/admin/shared/admin-form-dialog";
import { AdminSearchSelect } from "@/components/admin/shared/AdminSearchSelect";
import {
  searchAdminProductOptionsAction,
  searchAdminUserOptionsAction,
} from "@/actions/admin_lookup";
import { createQuestionAction } from "@/actions/product_question";

export type AdminQuestion = {
  id: string;
  product_id: string;
  product_name: string;
  user_id: string | null;
  user_name: string | null;
  question: string;
  answer: string | null;
  is_approved: boolean;
  created_at?: string;
};

const NONE_VALUE = "__none__";

export interface ProductOption {
  id: string;
  name: string;
}
export interface ProfileOption {
  id: string;
  name: string;
}

type CreateValues = {
  productId: string;
  productLabel: string;
  userId: string;
  userLabel: string;
  question: string;
  answer: string;
  isApproved: string;
};

const INITIAL: CreateValues = {
  productId: "",
  productLabel: "",
  userId: NONE_VALUE,
  userLabel: "",
  question: "",
  answer: "",
  isApproved: "false",
};

export function CreateQuestionDialog() {
  const router = useRouter();

  return (
    <AdminFormDialog<CreateValues>
      mode="create"
      title="Create Question"
      triggerLabel="Create Question"
      contentClassName="max-w-xl max-h-[90vh] overflow-y-auto"
      initialValues={INITIAL}
      submitLabel="Create Question"
      toastMessages={{ errorTitle: "Failed to create question" }}
      onSuccess={() => router.refresh()}
      onSubmit={async (values) => {
        if (!values.productId) {
          return { success: false, error: "Please select a product" };
        }
        if (!values.question.trim()) {
          return { success: false, error: "Question is required" };
        }
        const result = await createQuestionAction({
          product_id: values.productId,
          user_id: values.userId !== NONE_VALUE ? values.userId : null,
          question: values.question.trim(),
          answer: values.answer.trim() || null,
          is_approved: values.isApproved === "true",
        });
        if (!result.success) {
          return {
            success: false,
            error: result.error ?? "Failed to create question",
          };
        }
        return { success: true };
      }}
    >
      {({ values, setValues }) => (
        <>
          <div className="space-y-2">
            <Label htmlFor="qa-product">
              Product <span className="text-destructive">*</span>
            </Label>
            <AdminSearchSelect
              id="qa-product"
              value={values.productId}
              valueLabel={values.productLabel}
              onChange={(option) =>
                setValues((prev) => ({
                  ...prev,
                  productId: option?.id ?? "",
                  productLabel: option?.name ?? "",
                }))
              }
              search={searchAdminProductOptionsAction}
              placeholder="Select a product"
              searchPlaceholder="Search products…"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="qa-user">User (optional)</Label>
            <AdminSearchSelect
              id="qa-user"
              value={values.userId === NONE_VALUE ? "" : values.userId}
              valueLabel={
                values.userId === NONE_VALUE ? "Guest / Anonymous" : values.userLabel
              }
              onChange={(option) =>
                setValues((prev) => ({
                  ...prev,
                  userId: option?.id ?? NONE_VALUE,
                  userLabel: option?.name ?? "",
                }))
              }
              search={searchAdminUserOptionsAction}
              placeholder="Select a user or leave as guest"
              searchPlaceholder="Search by name or email…"
              noneLabel="Guest / Anonymous"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="qa-question">
              Question <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="qa-question"
              value={values.question}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, question: e.target.value }))
              }
              placeholder="Write the customer question here..."
              rows={3}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="qa-answer">Answer (optional)</Label>
            <Textarea
              id="qa-answer"
              value={values.answer}
              onChange={(e) =>
                setValues((prev) => ({ ...prev, answer: e.target.value }))
              }
              placeholder="Write the admin answer here..."
              rows={3}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="qa-approved">Approved</Label>
            <Select
              value={values.isApproved}
              onValueChange={(value) =>
                setValues((prev) => ({ ...prev, isApproved: value }))
              }
            >
              <SelectTrigger id="qa-approved">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="false">Pending</SelectItem>
                <SelectItem value="true">Approved</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </>
      )}
    </AdminFormDialog>
  );
}
