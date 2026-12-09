
import { CloseOutlined } from '@ant-design/icons';
import { Button, Modal, type ModalProps } from 'antd';
import clsx from 'clsx';
import React, { useMemo } from 'react';
import css from './index.module.less';

interface ModelProps
  extends Omit<ModalProps, 'onCancel' | 'footer' | 'title'> {
  children: React.ReactNode;
  title: string;
  subtitle?: string | React.ReactNode;
  onClose: () => void;
  onConfirm?: () => void;
  confirmText?: string;
  confirmDisabled?: boolean;
  showConfirm?: boolean;
  height?: number | string;
  extraRight?: React.ReactNode | string;
  fullScreen?: boolean;
  animation?: boolean;
}

/**
 * 自定义模态框组件
 * @param props 组件属性
 * @returns 返回自定义模态框组件
 */
const CustomModal: React.FC<ModelProps> = ({
  children,
  title,
  subtitle,
  onClose,
  onConfirm,
  confirmText,
  confirmDisabled = false,
  showConfirm = true,
  height,
  extraRight,
  fullScreen = false,
  animation = true,
  ...props
}) => {

  const animationOptions = useMemo(() => animation ? {} : { transitionName: '', maskTransitionName: '' }, [animation]);

  return (
    <Modal
      {...props}
      open={props.open}
      aria-label={title}
      onCancel={onClose}
      styles={{
        content: {
          padding: 0,
        },
      }}
      width={props.width || 800}
      closable={false}
      footer={null}
      className={clsx(css.customModal, fullScreen && css.fullScreen)}
      centered={true}
      {...animationOptions}
    >
      <div
        className={clsx(css.modelContainer, height && css.defaultHeight)}
        style={height ? { height: height } : undefined}
      >
        {/* 头部 */}
        <div className={css.header}>
          <div className={css.leftSection}>
            <Button
              aria-label="Close"
              color="default"
              variant="filled"
              icon={<CloseOutlined />}
              onClick={onClose}
            />
            <div className={css.titleWrapper}>
              <h2 className={css.title}>{title}</h2>
              <div className={css.subtitle}>{subtitle}</div>
            </div>
          </div>
          <div className={css.confirmButtonWrapper}>
            {extraRight}
            {showConfirm && (
              <Button
                className={css.confirmButton}
                type="primary"
                onClick={onConfirm}
                disabled={confirmDisabled}
              >
                {confirmText || 'Confirm'}
              </Button>
            )}
          </div>
        </div>

        {/* 内容区域 */}
        <div className={css.content}>
          <div className={css.contentInner}>{children}</div>
        </div>
      </div>
    </Modal>
  );
};

export default CustomModal;
