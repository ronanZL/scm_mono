import React, { useEffect } from 'react';
import { formatDateEnhanced } from './utils/index'
import { TooltipProps, Typography } from 'antd';
import styles from './index.module.less';
import { QuestionCircleOutlined } from '@ant-design/icons';
import Tooltip from '../tooltip';

type TEllipsis = {
  rows?: number;
  position?: 'end' | 'start' | 'middle' | 'both';
  front?: number;
  back?: number;
  tooltip?: boolean | string | React.ReactNode | TooltipProps;
  [key: string]: any;
}

type TTooltip = TooltipProps &{
  icon?: React.ReactNode;
  iconPosition?: 'start' | 'end' | null;
  [key: string]: any;
}

type TFormat = {
  type?: 'price' | 'number' | 'percent' | 'date';
  decimals?: number;
  currency?: string;
  formatter?: string;
}

type TEllipsisText = {
  children: React.ReactNode;
  className?: string;
  ellipsis?: TEllipsis;
  style?: React.CSSProperties
}

interface TextProps {
  text?: React.ReactNode | string | number | null | undefined; // 正常展示文本内容
  subText?: React.ReactNode | string | number | null | undefined; // 第二行文本内容
  children?: React.ReactNode | string | number | null | undefined;
  tooltip?: TTooltip; // 文本前后是否有 question icon 及其 tooltip 内容
  ellipsis?: TEllipsis; // 省略配置
  format?: TFormat;
  style?: React.CSSProperties;
  className?: string;
  width?: number | string;
  maxWidth?: number | string;
}

const formatText = (_value: string | number, options?: TFormat) => {
  const value = _value ?? ''
  if (!options || value === '') return value;
  const { type, currency = '$', decimals = 2, formatter = 'YYYY-MM-DD HH:mm:ss' } = options;
  const num = parseFloat(value + '');
  if (Number.isNaN(num) && type !== 'date') return value;
  switch (type) {
    case 'price':
      return `${currency}${num.toFixed(decimals)}`;
    case 'number':
      return num.toFixed(decimals);
    case 'percent':
      if ((value + '').includes('%')) return value;
      return `${(num * 100).toFixed(decimals)}%`;
    case 'date':
      const date = new Date(value);
      return formatDateEnhanced(date, formatter);
    default:
      return value;
  }
}

// 单行省略组件
const EllipsisText: React.FC<TEllipsisText> = ({ ellipsis, style, children, className }) => {
  const [isEllipsis, setIsEllipsis] = React.useState(false);
  const [content, setContent] = React.useState<React.ReactNode>(children);
  const [suffix, setSuffix] = React.useState<any>(ellipsis?.suffix);
  // 中间省略时，尾部需要展示的字符数
  useEffect(() => {
    if (ellipsis?.suffixCount && children && typeof children === 'string') {
      setContent(children.slice(0, children.length - ellipsis?.suffixCount));
      setSuffix(children.slice(-ellipsis.suffixCount).trim());
    } else {
      setContent(children)
    }
  }, [ellipsis, children])
  useEffect(() => {
    if (isEllipsis && ellipsis?.position === 'both' && typeof children === 'string') {
      setContent('...' + children)
    } else {
      setContent(children)
    }
  },[isEllipsis, ellipsis]);
  return (
    <Typography.Text
      className={[className].join(' ')}
      style={{
        ...style,
        ...(ellipsis && {
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          ...(ellipsis?.position === 'both' && {
            textOverflow: 'ellipsis',
          }),
        }),
        ...(ellipsis?.position === 'start' && isEllipsis ? {direction: 'rtl'} : {}),
        // direction: (ellipsis?.position === 'start' && isEllipsis) ? 'rtl' : 'ltr',
      }}
      ellipsis={{
        onEllipsis: (ellipsed) => {
          setIsEllipsis(ellipsed);
        },
        ...ellipsis,
        tooltip: typeof ellipsis?.tooltip === 'boolean' ? children : ellipsis?.tooltip,
        suffix
      }}
    >
      {content}
    </Typography.Text>
  )
}

const Text: React.FC<TextProps> = ({
  text,
  children,
  tooltip,
  ellipsis,
  format,
  style,
  className,
  width,
  maxWidth,
}) => {
  const rawValue = text ?? children;
  // 格式化文本展示
  if (format && (typeof rawValue === 'string' || typeof rawValue === 'number')) {
    return <span>{formatText(rawValue, format)}</span>;
  }

  // 其他展示
  const otherChildren = () => {
    const {singleLine, iconPosition, icon, iconGap, title = rawValue, style,  ...prop} = tooltip || {};
    let iconNode = null;
    if (tooltip) {
      let iconStyle = {}
      if (iconGap) {
        Object.assign(iconStyle, iconPosition === 'start' ? {marginRigth: iconGap} : {marginLeft: iconGap})
      }
      iconNode = tooltip && (
        <ins style={iconStyle}>
          <Tooltip
            iconPosition={iconPosition}
            title={title}
            className={styles.icon}
            icon={icon ?? <QuestionCircleOutlined />}
            {...prop}
          />
        </ins>
      )
    }
    
    const content =
      <span
        className={singleLine ? styles.singleText : ''}
      >
        {rawValue}
      </span>
    return (
      <div
        className={[
          styles.text,
          className,
          tooltip ? styles.withToolTip : '',
          singleLine ? styles.singleLine : ''
        ].filter(Boolean).join(' ')}
        style={{ ...style, width }}
      >
        {iconPosition === 'start' && iconNode}
        {content}
        {iconPosition === 'end' && iconNode}
      </div>
      )
  }

  // 其他情况展示
  // 多行省略使用 Typography.Paragraph
  // 单行使用 Typography.Text  
  const ellipsisChildren = () => {
    const multiple = ellipsis?.rows && ellipsis?.rows > 1
    return (
      <>
        {
          multiple ?
            <Typography.Paragraph
              style={{ margin: 0, ...style, width, maxWidth: maxWidth }}
              className={className}
              ellipsis={ellipsis}
            >
              {rawValue}
            </Typography.Paragraph>
            :
            <EllipsisText
              ellipsis={ellipsis}
              style={{ ...style, width: width, maxWidth: maxWidth }}
              className={className}
            >
              {rawValue}
            </EllipsisText>
        }
      </>
    )
  }
  return (
    <>
      { ellipsis ? ellipsisChildren() : otherChildren()}
    </>
  )
}
export default Text