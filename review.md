Review chi tiết code của bạn. Code đang hoạt động khá tốt, nhưng còn một số vấn đề cần cải thiện, đặc biệt về maintainability, UX, performance và best practices hiện tại của Shopify App.

1. Điểm mạnh

Sử dụng Zod validation cả client + server → rất tốt.
Dùng Web Components (<s-page>, <s-section>, <s-text-field>...) → đúng hướng.
Tích hợp data-save-bar và data-discard-confirmation → chuẩn Shopify.
Dùng useFetcher thay vì useSubmit + full form → hợp lý cho UX.
Resource Picker qua App Bridge → đúng cách.

2. Vấn đề cần cải thiện (ưu tiên cao → thấp)
   🔴 Vấn đề nghiêm trọng / Nên fix ngay

Form handling quá thủ công
Bạn đang mix giữa controlled state (useState) và native form (fd.get()).
Dễ bị lệch dữ liệu, khó maintain khi form phức tạp hơn.
Khuyến nghị mạnh: Chuyển sang React Hook Form + Zod như mình đã ví dụ trước.

Client validation lặp lại và không đồng bộ
Bạn validate bằng Zod trong handleSubmit, rồi lại submit lên server validate lần nữa.
Dùng react-hook-form + zodResolver sẽ sạch và đồng bộ hơn nhiều.

State phân mảnh quá nhiều
discountType, discountValue, status, products, validationErrors... → nên gom vào một form state.

🟡 Cải thiện tốt nên làm

Binding với Web Components chưa tối ưu
s-text-field dùng name + onSubmit lấy FormData → không đồng bộ với React state.
s-switch, s-date-field cần xử lý onChange thủ công → rất dễ lỗi.

Error handling chưa đẹp
Chỉ show chung một banner với tất cả lỗi.
Nên show lỗi từng field (error={errors.title}) như Polaris khuyến nghị.

Performance & Re-render
handleSubmit phụ thuộc vào nhiều state → tạo mới callback liên tục.
useCallback đang thiếu dependencies hoặc có dependencies không cần thiết.

Type safety
fetcher.data cast thủ công nhiều lần → nên define type riêng.

3. Gợi ý cấu trúc code sau khi refactor (tóm tắt)
   tsximport { useForm, Controller } from "react-hook-form";
   import { zodResolver } from "@hookform/resolvers/zod";

export default function CreateBundlePage() {
const fetcher = useFetcher();
const shopify = useAppBridge();

const {
register,
handleSubmit,
control,
setValue,
watch,
formState: { errors },
reset,
} = useForm<BundleFormType>({
resolver: zodResolver(bundleFormSchema),
defaultValues: { ... },
});

const products = watch("products"); // hoặc dùng Controller nếu phức tạp

const onSubmit = (data: BundleFormType) => {
fetcher.submit({ data: JSON.stringify(data) }, { method: "post" });
};

return (
<form onSubmit={handleSubmit(onSubmit)} data-save-bar>
<s-page heading="Create new bundle">
{/_ ... _/}

        <s-text-field
          label="Bundle Name"
          error={errors.title?.message}
          {...register("title")}
        />

        {/* Với Switch/DateField dùng Controller */}
        <Controller
          name="status"
          control={control}
          render={({ field }) => (
            <s-switch
              label="Active"
              checked={field.value}
              onChange={field.onChange}
            />
          )}
        />

        {/* BundleProductsSection nên nhận control hoặc onChange + value */}
      </s-page>
    </form>

);
}
