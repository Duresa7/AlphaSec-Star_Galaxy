import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Tour } from '@/components/map/core/Tour';

it('keeps the steps for controls that appear together with the tour', () => {
  render(
    <>
      <Tour
        steps={[
          { title: 'Welcome', body: '' },
          { target: '#search', title: 'Search', body: '' },
          { target: '#admins-only', title: 'Add', body: '' },
        ]}
        onClose={() => {}}
      />
      <button id="search" type="button" />
    </>,
  );
  expect(screen.getByText('1 of 2')).toBeTruthy();
});
