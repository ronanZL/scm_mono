import { Flex } from 'antd';
import React from 'react';
import CustomEmpty from './empty';
import styles from './index.module.less';

interface EmptyContentProps {
  title?: string;
  description?: string;
  buttonText?: string;
  buttonOnClick?: () => void;
  descriptionNode?: React.ReactNode;
  buttonNode?: React.ReactNode;
  style?: React.CSSProperties;
  emptySize?: 'Small' | 'Medium' | 'Large';
}

const EmptyContent: React.FC<EmptyContentProps> = ({
  title = '',
  description = '',
  buttonText = '',
  descriptionNode,
  buttonNode,
  buttonOnClick,
  style,
  emptySize = 'Small',
}) => (
  <Flex
    className={styles.emptyContent}
    align="center"
    justify="center"
    style={style}
  >
    <CustomEmpty
      title={title}
      description={description}
      descriptionNode={descriptionNode}
      buttonText={buttonText}
      buttonNode={buttonNode}
      buttonOnClick={buttonOnClick}
      emptySize={emptySize}
    />
  </Flex>
);

export default EmptyContent;
