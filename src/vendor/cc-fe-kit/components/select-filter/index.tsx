import { CloseCircleFilled, SearchOutlined } from '@ant-design/icons';
import { Checkbox, Input, Radio } from 'antd';
import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import styles from './index.module.less';

export interface FilterOption {
  label: string;
  value: string | number;
  disabled?: boolean;
}

export interface FilterProps {
  value?: string | number | (string | number)[];
  onChange?: (value: string | number | (string | number)[]) => void;
  options?: FilterOption[];
  disabled?: boolean;
  style?: React.CSSProperties;
  className?: string;
  searchPlaceholder?: string;
  label?: string;
  mode?: 'single' | 'multiple';
  onSearch?: (searchText: string) => void;
  loading?: boolean;
  onHide?: (value?: any) => void;
  onClear?: () => void;
  maxLength?: number;
}

function arraysEqual(a: string | number | (string | number)[], b: string | number | (string | number)[]) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const SelectFilter: React.FC<FilterProps> = ({
  value,
  onChange,
  label,
  options = [],
  disabled = false,
  style,
  className,
  searchPlaceholder = '请输入搜索内容',
  mode = 'single',
  onSearch,
  loading = false,
  onHide,
  onClear,
  maxLength,
}) => {
  const [isOpen, setIsOpen] = useState<boolean | null>(null);

  // 本地值处理
  const [localSingleValue, setLocalSingleValue] = useState('');
  const [localMultipleValue, setLocalMultipleValue] = useState<string[]>([]);

  useEffect(() => {
    // console.log(arraysEqual(['jack', 'lucy'], ['jack','lucy']), 'arraysEqual');

    // 单选模式下，直接赋值
    if (mode === "single" && value !== localSingleValue) {
      setLocalSingleValue(value as string);
    }
    // 多选模式下，将 value 转换为数组并排序
    if (mode === "multiple" && !arraysEqual(value as string[] | number[], localMultipleValue)) {
      setLocalMultipleValue(Array.isArray(value) ? value.sort() as string[] : []);
    }
  }, [mode, value]);
  

  const [searchValue, setSearchValue] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  // 多选模式下的值处理
  const selectedValues: (string | number)[] = (() => {
    const value = mode === "single" ? localSingleValue : localMultipleValue;
    if (mode === 'multiple') {
      return Array.isArray(value) ? value : [];
    }
    return value ? [value as string | number] : [];
  })();

  // 单选模式下，显示选中的 label
  const getDisplayText = () => {
    const value = mode === "single" ? localSingleValue : localMultipleValue;
    if (mode === 'single') {
      if (!value || value === 'all') return '';
      const selected = options.find(opt => opt.value === value);
      return selected?.label || '';
    }

    // 多选模式
    if (selectedValues.length === 0) return '';
    if (selectedValues.length === 1) {
      const selected = options.find(opt => opt.value === selectedValues[0]);
      return selected?.label || '';
    }

    return `${selectedValues.length}`;
  };

  // 处理搜索输入变化
  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    setSearchValue(newValue);
    onSearch?.(newValue);
  };

  // 点击外部关闭下拉框
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setSearchValue('');
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    if (isOpen === false) {
      onHide?.(value);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // 处理选择
  const handleSelect = (optionValue: string | number) => {
    if (disabled) return;
    if (mode === 'single') {
      // 单选模式：如果点击的是已选中的选项，则取消选中
      setIsOpen(false);
      setSearchValue('');
      onChange?.(optionValue);
      setLocalSingleValue(optionValue as string);
    } else {
      // 多选模式
      const newValues = [...selectedValues];
      const index = newValues?.indexOf?.(optionValue);

      if (index > -1) {
        newValues.splice(index, 1);
      } else {
        newValues.push(optionValue);
      }

      onChange?.(newValues.sort());
      setLocalMultipleValue(newValues.sort() as string[]);
    }
  };

  // 处理清除
  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (mode === 'multiple') {
      onChange?.([]);
      setLocalMultipleValue([]);
    } else {
      setLocalSingleValue('');
      onChange?.('');
    }
    onClear?.();
  };

  // 切换下拉框
  const handleToggle = () => {
    if (disabled) return;
    setIsOpen(!isOpen);
    if (!isOpen) {
      setSearchValue('');
    }
  };

  // 判断选项是否被选中
  const isOptionSelected = (optionValue: string | number) =>
    selectedValues.includes(optionValue);


  return (
    <div
      ref={containerRef}
      className={`${styles.customSelect} ${className || ''} ${disabled ? styles.disabled : ''}`}
      style={style}
    >
      {/* 选择器头部 */}
      <div
        className={`${styles.selectHeader} ${isOpen ? styles.selectHeaderOpen : ''}`}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-expanded={!!isOpen}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleToggle(); } if (e.key === "Escape") setIsOpen(false); }}
        onClick={handleToggle}
      >
        {label && <span className={styles.selectLabel}>{label}</span>}
        {getDisplayText() && (
          <span className={styles.selectValue}>{getDisplayText()}</span>
        )}

        {/* 多选模式下的清除按钮 */}
        {
          // isHovered &&
          selectedValues.length > 0 && !disabled && (
            <CloseCircleFilled
              className={styles.clearIcon}
              onClick={handleClear}
            />
          )
        }
      </div>

      {/* 下拉面板 */}
      {isOpen && (
        <div className={styles.selectDropdown}>
          {/* 搜索框 - 只在有 onSearch 时显示 */}
          {onSearch && (
            <div className={styles.searchBox}>
              <Input
                type="text"
                placeholder={searchPlaceholder}
                prefix={<SearchOutlined />}
                value={searchValue}
                onChange={handleSearchChange}
                maxLength={maxLength}
                // className={styles.searchInput}
              />
            </div>
          )}

          {/* 选项列表 */}
          <div className={styles.optionList}>
            {loading && <div className={styles.emptyData}>Loading...</div>}

            {!loading && options.length > 0 && (
              <>
                {options.map(option => {
                  const selected = isOptionSelected(option.value);
                  const handleClick = () => {
                    if (!option.disabled) {
                      handleSelect(option.value);
                    }
                  };

                  return (
                    <div
                      key={option.value}
                      className={clsx({
                        [styles.optionItem] : true,
                        [styles.optionSelected] : selected,
                        [styles.optionDisabled] : option.disabled,
                      })}
                      role="button"
                      tabIndex={option.disabled ? -1 : 0}
                      aria-label={option.label}
                      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleClick(); } if(e.key === "Escape") setIsOpen(false); }}
                      onClick={handleClick}
                    >
                      {mode === 'multiple' && (
                        <Checkbox
                          tabIndex={-1}
                          aria-hidden="true"
                          checked={selected}
                          disabled={option.disabled}
                        />
                      )}
                      {mode === 'single' && (
                        <Radio
                          tabIndex={-1}
                          aria-hidden="true"
                          checked={selected}
                          disabled={option.disabled}
                        />
                      )}
                      <span>{option.label}</span>
                    </div>
                  );
                })}
              </>
            )}

            {!loading && options.length === 0 && (
              <div className={styles.emptyData}>暂无数据</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SelectFilter;
