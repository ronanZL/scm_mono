import { useEffect, useState, type ComponentProps } from "react";
import { Modal as AntModal } from "antd";
import { Button, Modal as KitModal } from "./index";
import "./business.css";

// Keep existing form submission/loading semantics while using the Demo's Kit dialog.
type Props = Omit<
  ComponentProps<typeof KitModal>,
  "title" | "onClose" | "onConfirm"
> & {
  title?: string;
  onCancel: () => void;
  onOk: () => void;
  confirmLoading?: boolean;
};
function FormModal({
  title = "",
  onCancel,
  onOk,
  confirmLoading,
  confirmText = "保存",
  children,
  ...props
}: Props) {
  const [smallScreen, setSmallScreen] = useState(
    () => window.matchMedia("(max-width: 767px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const update = () => setSmallScreen(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return (
    <KitModal
      {...props}
      wrapClassName={`business-form-dialog ${props.wrapClassName || ""}`}
      height={props.height ?? "auto"}
      fullScreen={props.fullScreen ?? smallScreen}
      title={title}
      onClose={() => {
        if (!confirmLoading) onCancel();
      }}
      showConfirm={false}
      extraRight={
        <Button type="primary" loading={confirmLoading} onClick={onOk}>
          {confirmText}
        </Button>
      }
    >
      <div className="business-modal-body">{children}</div>
    </KitModal>
  );
}
export const Modal = Object.assign(FormModal, {
  confirm: AntModal.confirm,
  info: AntModal.info,
});

// Capabilities without Kit equivalents stay behind the common UI boundary.
export {
  App,
  Card,
  Checkbox,
  Collapse,
  Descriptions,
  Form,
  Space,
  Spin,
  Switch,
  Table,
  Typography,
  Upload,
  ConfigProvider,
} from "antd";
// This existing tax-policy selector uses boolean option values; preserve its contract.
export { Select as PolicySelect } from "antd";
