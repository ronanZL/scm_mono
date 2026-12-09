
import { DownOutlined } from '@ant-design/icons';
import { Select } from 'antd';
import clsx from 'clsx';
import React, { useEffect, useRef, useState } from 'react';
import styles from './index.module.less';

export interface CustomSelectOption {
  label: string;
  value: string | number;
  disabled?: boolean;
}

export interface CustomSelectProps {
  value?: string | number;
  onChange?: (value: string | number) => void;
  options?: CustomSelectOption[];
  disabled?: boolean;
  style?: React.CSSProperties;
  className?: string;
  label?: string;
  placeholder?: string;
  required?: boolean;
  allowCreate?: boolean; // 是否允许创建新选项
  onCreate?: (value: string) => void; // 创建新选项时的回调
  onSearch?: (value: string) => void;
  loading?: boolean;
  allowClear?: boolean;
  showSearch?: boolean;
  size?: 'small' | 'middle' | 'large';
  open?: boolean;
}

const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onChange,
  label,
  options = [],
  disabled = false,
  style,
  className,
  placeholder,
  required = false,
  allowCreate = false,
  onCreate,
  onSearch,
  loading = false,
  allowClear = true,
  showSearch = false,
  size = 'middle',
  open = false,
}) => {
  const [isFilled, setIsFilled] = useState(false);
  const [localValue, setLocalValue] = useState(value);
  const [searchValue, setSearchValue] = useState('');
  const selectRef = useRef<any>(null);

  // 点击容器时聚焦 Select
  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    selectRef.current?.focus();
  };

  const handleFocus = () => {
    setIsFilled(true);
  };

  const handleBlur = () => {
    if (localValue === undefined || localValue === null) {
      setIsFilled(false);
    }
    setSearchValue('');
  };

  const handleSearch = (searchText: string) => {
    setSearchValue(searchText);
    onSearch?.(searchText);
  };

  const handleChange = (newValue: string | number) => {
    // 如果选择的是创建选项
    if (newValue === '__CREATE_NEW__' && searchValue) {
      // 调用 onCreate 回调
      if (onCreate) {
        onCreate(searchValue);
      }
      // 选中新创建的值
      setLocalValue(searchValue);
      onChange?.(searchValue);
      setSearchValue('');
    } else {
      setLocalValue(newValue);
      onChange?.(newValue);
    }

    //清空选中值时，标签不浮动
    if(!newValue) {
      setIsFilled(false);
      return;
    };
  };

  // 当有值时，标签应该浮动
  useEffect(() => {
    if (value !== undefined && value !== null) {
      setIsFilled(true);
    } else {
      setIsFilled(false);
    }
    setLocalValue(value);
  }, [value]);

  // 构建最终的选项列表，如果允许创建且有搜索值，则在顶部添加创建选项
  const finalOptions = React.useMemo(() => {
    const createOptionValue = '__CREATE_NEW__';

    // 过滤选项
    const filteredOptions = searchValue
      ? options.filter(option =>
          option.label.toLowerCase().includes(searchValue.toLowerCase()),
        )
      : options;

    // 检查是否已存在完全匹配的选项
    const exactMatch = options.find(
      opt => opt?.label?.toLowerCase() === searchValue?.toLowerCase(),
    );

    // 如果允许创建、有搜索值、且不存在完全匹配的选项，则添加创建选项
    if (allowCreate && searchValue && !exactMatch) {
      return [
        {
          label: searchValue,
          value: createOptionValue,
          className: 'create-option',
        },
        ...filteredOptions,
      ];
    }

    return filteredOptions.map(item => ({
      ...item,
      title: null,
    }));
  }, [allowCreate, searchValue, options]);

      // 根据 size 设置 label 的 translateY 偏移值
      const labelTranslateY = size === 'small' ? 16 : size === 'middle' ? 18 : 20;

  return (
    <div
      className={`${styles.custom} ${disabled ? styles.disabledText : ''} ${className || ''} ${size ? styles[`${size}`] : ''}`}
      onClick={handleClick}
      style={{ width: style?.width || '100%' }}
    >
      <div
        className={`${styles.input} ${styles.inputError ?? ''} custom-form-error`}
        style={style}
      >
        <Select
          ref={selectRef}
          value={localValue}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onSearch={showSearch ? handleSearch : undefined}
          disabled={disabled}
          showSearch={showSearch}
          allowClear={allowClear}
          filterOption={false}
          placeholder={isFilled ? placeholder : ''}
          loading={loading}
          options={finalOptions}
          maxTagTextLength={10}
          popupRender={(originNode: React.ReactNode) => {
            return (
              <div className={clsx('msu-select-popup',  `msu-select-popup-${size || 'middle'}`)}>
                  {originNode}
              </div>  
            );
          }}
          // 自定义选项渲染
          optionRender={option => {
            // 如果是创建选项，显示特殊样式
            if (option.value === '__CREATE_NEW__') {
              return (
                <div>
                  <div className={clsx(styles.createOption, size ? styles[`${size}`] : '')}>
                    <span className={styles.createValue}>{option.label}</span>
                    <span className={styles.createText}>(Create)</span>
                  </div>
                </div>
              );
            }
            // 普通选项
            return <div>{option.label}</div>;
          }}
          notFoundContent={
            <div className={styles.emptyText}>暂无数据</div>
          }
          styles={{
            popup: {
              root: {
                borderRadius: '16px',
                padding: '8px',
              },
            },
          }}
          size={size}
          rootClassName={styles.selectPopup}
          style={{
            border: 'none',
            boxShadow: 'none',
            // transform: 'translateY(12px)',
            opacity: isFilled ? 1 : 0,
            transition: 'opacity 0.3s',
            height: size === 'large' ? 64 : size === 'middle' ? 56 : 48,
          }}
          // 支持创建新选项
          {...(allowCreate
            ? {
                mode: undefined,
                onInputKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
                  if (e.key === 'Enter' && searchValue) {
                    // 检查是否已存在完全匹配的选项
                    const exactMatch = options.find(
                      opt =>
                        opt.label.toLowerCase() === searchValue.toLowerCase(),
                    );

                    // 如果没有完全匹配的选项，则创建新选项
                    if (!exactMatch) {
                      e.preventDefault();
                      e.stopPropagation();

                      // 调用 onCreate 回调，让外部处理创建逻辑
                      if (onCreate) {
                        onCreate(searchValue);
                      }

                      // 选中新创建的值
                      onChange?.(searchValue);
                      setSearchValue('');
                    }
                  }
                },
              }
            : {})}
          // open={open}
        />
      </div>
      <div
        className={clsx({
          [styles.suffix]: true,
          [styles.suffixShow]: isFilled,
        })}
      >
        <DownOutlined className={styles.downIcon} />
      </div>
      <div className={styles.label}>
        <div
          className={styles.labelContent}
          style={{
            transform: isFilled
              ? `translateY(calc(-50% + ${labelTranslateY}px)) scale(0.9)`
              : 'translateY(0px) scale(1)',
          }}
        >
          <label
            className={`${styles.labelText} ${required ? styles.required : ''} ${disabled ? styles.disabledText : ''}`}
          >
            {label}
          </label>
        </div>
      </div>
      {disabled && (
        <div
          className={styles.disabledMask}
          onClick={e => e.stopPropagation()}
        />
      )}
    </div>
  );
};

export default CustomSelect;
