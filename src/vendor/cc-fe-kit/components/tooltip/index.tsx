import React from "react";
import { Tooltip as AntTooltip, TooltipProps as AntTooltipProps } from "antd";
import { QuestionCircleOutlined } from "@ant-design/icons";

type TooltipProps = AntTooltipProps & {
  icon?: React.ReactNode;
  iconSize?: number | string;
  iconGap?: number | string;
  iconPosition?: 'start' | 'end' | null;
  [key: string]: any;
};

const Tooltip: React.FC<TooltipProps> = (props: TooltipProps) => {
  const { icon = <QuestionCircleOutlined />, iconPosition, iconSize, iconGap, ...rest } = props;
  // Explicit null means the supplied child is the trigger, without an extra help icon.
  if (iconPosition === null && rest.children) {
    return <AntTooltip {...rest} styles={{ body: { borderRadius: '12px' } }}>{rest.children}</AntTooltip>;
  }
  // const hasChildren = Boolean(rest.children);

  // children 时,根据iconPosition 设置左或右间距
  const gapStyle = iconGap ? (iconPosition === 'start' ? { marginRight: iconGap } : { marginLeft: iconGap }) : {};

  // 常见图标类使用 fontSize；同时设置宽高以兼容 svg/img
  const size = iconSize || 16;
  const sizeStyle = { fontSize: size, width: size, height: size }
  const iconNode = icon
    ? React.isValidElement(icon)
      ? React.cloneElement(icon as React.ReactElement, {
          style: { ...( (icon as any)?.props?.style ?? {} ), cursor: 'pointer', ...sizeStyle, ...gapStyle },
        })
      : (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            cursor: 'pointer',
            ...sizeStyle,
            ...gapStyle
          }}
        >
          {icon}
        </span>
      )
    : null;

  return (
    <>
      {
        rest.children ?
          (
            <>
              <span className={rest.className}>
                {
                  (icon && iconPosition === 'start')
                    ?
                    <AntTooltip {...rest} styles={{
                      body: {
                        borderRadius: '12px'
                      }
                    }}>{iconNode}</AntTooltip>
                    :
                    null
                }
                {rest.children}
                {
                  (icon && iconPosition !== 'start')
                    ?
                    <AntTooltip {...rest} styles={{
                      body: {
                        borderRadius: '12px'
                      }
                    }}>{iconNode}</AntTooltip>
                    :
                    null
                }
              </span>
            </>
          )
          :
          <AntTooltip {...rest} styles={{
            body: {
              borderRadius: '12px'
            }
          }}>
            {iconNode}
          </AntTooltip>
      }
    </>
  );
}
export default Tooltip;