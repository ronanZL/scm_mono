import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Input, InputProps } from 'antd';
import { LoadingOutlined, SearchOutlined } from '@ant-design/icons';
import { debounce } from './utils/index';
import styles from './index.module.less';

type SearchInputProps = InputProps & {
  onSearch?: (value?: string) => void;
  debounceTime?: number;
  icon?: React.ReactNode;
  loading?: boolean
};

const SearchInput: React.FC<SearchInputProps> = ({
  onSearch,
  debounceTime = 500,
  value: propValue,
  onChange,
  icon,
  loading = false,
  ...restProps
}) => {
  const [innerValue, setInnerValue] = useState<string>(propValue as string || '');

  // 保持最新 onSearch 引用
  const onSearchRef = useRef(onSearch);
  useEffect(() => {
    onSearchRef.current = onSearch;
  }, [onSearch]);

  // 防抖搜索函数
  const handleSearch = useMemo(() => {
    return debounce((value: string) => {
      onSearchRef.current?.(value);
    }, debounceTime);
  }, [debounceTime]);

  // 卸载清理
  useEffect(() => {
    return () => {
      handleSearch.cancel();
    };
  }, [handleSearch]);

  // 可控模式同步 propValue
  useEffect(() => {
    if (propValue !== undefined) {
      setInnerValue(propValue as string);
    }
  }, [propValue]);

  // 输入变化
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (loading) {
      e.preventDefault()
      return
    }
    const newValue = e.target.value;
    setInnerValue(newValue);

    // 防抖触发搜索
    handleSearch(newValue);

    // 保留父组件 onChange
    onChange?.(e);
  };

  // 按回车立即搜索
  const handlePressEnter = () => {
    if (loading) return
    handleSearch(innerValue);
    handleSearch.flush();
  };

  return (
    <Input
      size={'small'}
      className={styles.searchInput}
      prefix={restProps.prefix || icon ||<SearchOutlined />}
      {...restProps}
      value={innerValue}
      onChange={handleChange}
      onPressEnter={handlePressEnter}
      suffix={loading ? <LoadingOutlined /> : restProps.suffix}
    />
  );
};

export default SearchInput;
