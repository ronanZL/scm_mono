// Local adaptation: the documentation does not publish the referenced PNG.
import { RightOutlined } from '@ant-design/icons';
import { Button, Empty, Flex } from 'antd';
import React from 'react';
import styles from './index.module.less';

const CustomEmpty = ({
  style,
  title,
  titleNode,
  description,
  descriptionNode,
  buttonText,
  buttonOnClick,
  buttonNode,
  emptySize = 'Small',
  children,
}: {
  style?: React.CSSProperties;
  title?: string | null | undefined;
  titleNode?: React.ReactNode;
  description?: string | null | undefined;
  descriptionNode?: React.ReactNode;
  buttonText?: string | null | undefined;
  buttonOnClick?: () => void;
  emptySize?: 'Small' | 'Medium' | 'Large';
  buttonNode?: React.ReactNode;
  children?: React.ReactNode;
}) => (
  <Empty
    style={style}
    // image={Empty.PRESENTED_IMAGE_SIMPLE}
    image={Empty.PRESENTED_IMAGE_SIMPLE}
    className={`${styles['emptyDataImage' + emptySize]} ${styles.empty}`}
    description={
      <Flex vertical gap={8}>
        {titleNode ? (
          titleNode
        ) : (
          <>
            {title && (
              <div
                className={styles.title}
                dangerouslySetInnerHTML={{ __html: title }}
              />
            )}
          </>
        )}
        {descriptionNode ? (
          descriptionNode
        ) : (
          <>
            {description && (
              <div
                className={styles.description}
                dangerouslySetInnerHTML={{ __html: description as string }}
              />
            )}
          </>
        )}
        {buttonNode ? (
          buttonNode
        ) : (
          <>
            {buttonText && buttonOnClick && (
              <Flex justify="center">
                <Button
                  className={styles.button}
                  type="link"
                  icon={<RightOutlined />}
                  iconPosition="end"
                  onClick={() => {
                    buttonOnClick?.();
                  }}
                >
                  {buttonText}
                </Button>
              </Flex>
            )}
          </>
        )}
      </Flex>
    }
  >
    {children}
  </Empty>
);

export default CustomEmpty;
